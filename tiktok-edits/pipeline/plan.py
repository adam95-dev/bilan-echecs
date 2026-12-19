#!/usr/bin/env python3
"""Construit engine/timeline.json à partir d'une fiche de partie et d'un son.

    python3 pipeline/plan.py games/<partie>.json <id du son> [--length 28.5]

Chaque coup est posé sur un vrai pic de la musique (un poil avant), les coups brillants sur
les pics les plus forts : voir beatsync.assign.
"""
import argparse, io, json, re, shutil, sys
from pathlib import Path
import chess, chess.pgn, numpy as np, soundfile as sf, librosa

sys.path.insert(0, str(Path(__file__).parent))
from beatsync import Peaks, assign
from sound import sound_spec, wav_path, find_segment

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / 'engine'
NAMES = 'xPNBRQK'


def ply_of(key, moves_san):
    """'21...Qh4', '16.Nd5' ou '42' -> numéro de demi-coup (1 = premier coup blanc)."""
    if str(key).isdigit(): return int(key)
    m = re.match(r'^\s*(\d+)\s*(\.\.\.|\.)\s*(\S+)', key)
    if not m: raise SystemExit(f'clé de coup illisible : {key}')
    n, dots, san = int(m.group(1)), m.group(2), m.group(3).rstrip('!?')
    ply = 2 * n - (1 if dots == '.' else 0)
    if moves_san[ply - 1].rstrip('+#') != san.rstrip('+#'):
        raise SystemExit(f'{key} : le coup {ply} de la partie est {moves_san[ply - 1]}')
    return ply


def tempo(path, start, length):
    y, sr = librosa.load(str(path), sr=22050, mono=True, offset=start, duration=length)
    bpm = float(np.atleast_1d(librosa.beat.beat_track(y=y, sr=sr)[0])[0])
    beat = 60 / bpm
    while beat < 0.38: beat *= 2
    while beat > 0.62: beat /= 2
    return round(beat, 4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('game'); ap.add_argument('sound')
    ap.add_argument('--length', type=float, default=None, help='durée de musique utilisée (s)')
    ap.add_argument('--out', default=str(ENGINE / 'timeline.json'))
    a = ap.parse_args()

    G = json.load(open(a.game))
    S = sound_spec(a.sound)
    wav = wav_path(S)
    L = a.length or G.get('length') or S.get('length') or 28.5
    music_in = S.get('start')
    if music_in is None:
        music_in, why = find_segment(wav, L); print(f'passage choisi automatiquement : {music_in} s ({why})')
    total = sf.info(str(wav)).duration
    L = min(L, total - music_in - 0.05, (S['end'] - music_in) if S.get('end') else 1e9)
    BEAT = S.get('beat') or tempo(wav, music_in, L)
    P = Peaks(str(wav), music_in, L + 0.5)

    # ---- partie
    game = chess.pgn.read_game(io.StringIO(G['pgn']))
    moves = list(game.mainline_moves())
    b0 = game.board(); san_all = []
    for mv in moves: san_all.append(b0.san(mv)); b0.push(mv)
    first = ply_of(G['from'], san_all)
    last_ply = ply_of(G['to'], san_all) if G.get('to') else len(moves)
    keys = {ply_of(k, san_all): v for k, v in G.get('key', {}).items()}
    hero_side = G['hero_side']

    def build(first):
        b = game.board()
        for mv in moves[:first - 1]: b.push(mv)
        start_fen = b.fen(); out = []
        for ply in range(first, last_ply + 1):
            mv = moves[ply - 1]; san = b.san(mv); piece = b.piece_at(mv.from_square)
            num = (ply + 1) // 2; white = piece.color == chess.WHITE
            cap_sq = mv.to_square; ep = None
            if b.is_en_passant(mv):
                cap_sq = mv.to_square + (-8 if white else 8); ep = chess.square_name(cap_sq)
            cap = b.piece_at(cap_sq) if b.is_capture(mv) else None
            rook = None
            if b.is_castling(mv):
                r = chess.square_rank(mv.from_square)
                rook = [chess.square_name(chess.square(7, r)), chess.square_name(chess.square(5, r))] if b.is_kingside_castling(mv) \
                    else [chess.square_name(chess.square(0, r)), chess.square_name(chess.square(3, r))]
            promo = ('w' if white else 'b') + NAMES[mv.promotion] if mv.promotion else None
            b.push(mv)
            check = b.is_check(); ksq = chess.square_name(b.king(b.turn)) if check else None
            path = []
            if check:
                for s in b.checkers():
                    path.append(chess.square_name(s))
                    for q in sorted(chess.SquareSet(chess.between(s, b.king(b.turn))), key=lambda q: chess.square_distance(s, q)):
                        path.append(chess.square_name(q))
            k = keys.get(ply, {})
            nag = k.get('nag')
            suffix = {'brilliant': '!!', 'great': '!'}.get(nag, '')
            out.append(dict(ply=ply, num=num, white=white, san=san,
                label=k.get('label', f"{num}.{'' if white else '..'} {san}{suffix}"),
                frm=chess.square_name(mv.from_square), to=chess.square_name(mv.to_square),
                piece=('w' if white else 'b') + NAMES[piece.piece_type],
                captured=(('w' if cap.color else 'b') + NAMES[cap.piece_type]) if cap else None,
                ep=ep, rook=rook, promo=promo,
                check=check, king=ksq, path=path, mate=b.is_checkmate(),
                nag=nag, caption=k.get('caption', ''), hero=float(k.get('hero', 1.0 if nag == 'brilliant' else 0.5 if nag else 0.0)),
                sound='check' if check else ('capture' if cap else ('castle' if rook else ('self' if (('w' if white else 'b') == hero_side) else 'opp'))),
                final=(ply == last_ply)))
        return start_fen, out, b

    # ---- budget de temps
    portrait = G.get('portrait')
    T_FIRST = 2.3
    TS = P.snap(L - 1.0, win=0.4)[0]
    threat = G.get('threat')
    lk = next((v for k, v in G.get('key', {}).items() if ply_of(k, san_all) == last_ply), {})
    final_hero = float(lk.get('hero', 1.0 if lk.get('nag') == 'brilliant' else 0.5 if lk.get('nag') else 0.0)) >= 0.8
    tail = (2.8 + 6 * BEAT) if threat else (2.8 + 4 * BEAT) if final_hero else 3.4
    t_last_max = TS - tail

    def units(out):
        g = [0.0]
        for i in range(1, len(out)):
            m, p = out[i], out[i - 1]; u = 1.0
            if m['hero'] >= 0.8: u = 3.0
            if p['hero'] >= 0.8: u = max(u, 2.5)
            if m['nag'] and m['hero'] < 0.8: u = max(u, 1.5)
            if m['check'] or m['captured']: u = max(u, 1.2)
            g.append(u)
        return g

    key_plies = sorted(keys)
    while True:
        start_fen, out, final_board = build(first)
        g = units(out)
        scale = (t_last_max - T_FIRST) / (max(1e-6, sum(g)) * BEAT)
        if scale >= 0.75 or not key_plies or first >= key_plies[0] - 1: break
        first += 1                                    # trop de coups : on commence un peu plus tard
    if scale < 0.75: print(f'attention : séquence serrée (échelle {scale:.2f})')
    raw_scale = scale
    scale = float(np.clip(scale, 0.3 / BEAT, 1.5))
    planned = list(T_FIRST + BEAT * scale * np.cumsum(g))

    W = [3.0 if m['hero'] >= 0.8 else 2.0 if m['nag'] else 1.5 if (m['check'] or m['captured']) else 1.0 for m in out]
    MG = [0.0] + [0.6 if m['hero'] >= 0.8 else 0.3 for m in out[1:]]
    for m, (t, st) in zip(out, assign(P, planned, W, MG, win=min(0.3, 0.45 * BEAT * scale + 0.1))):
        m['t'] = t; m['peak'] = round(st, 2)
    for i, m in enumerate(out):
        m['gapBefore'] = round((m['t'] - out[i - 1]['t']) / BEAT, 3) if i else 4
        m['gapAfter'] = round((out[i + 1]['t'] - m['t']) / BEAT, 3) if i + 1 < len(out) else 6

    last = out[-1]['t']
    if raw_scale > 1.5:                               # séquence courte : la vidéo finit plus tôt au lieu d'étirer la fin
        t_end, st = P.snap(last + tail, win=0.5, min_strength=1.0)
        if st == 0.0: t_end = P.snap(last + tail, win=0.5)[0]
        TS = min(TS, t_end)
    if threat:
        outro_t = P.snap(last + 2 * BEAT, win=0.2)[0]
        outro_text_t = P.snap(last + 6 * BEAT, win=0.2)[0]
        threat = dict(threat, t=outro_t)
    elif final_hero:                                  # on laisse le « !! » du dernier coup à l'écran
        outro_t = P.snap(last + 3 * BEAT, win=0.2)[0]
        outro_text_t = P.snap(outro_t + 0.75, win=0.15)[0]
    else:
        outro_t = round(last + 0.42, 4)
        outro_text_t = P.snap(outro_t + 0.75, win=0.15)[0]

    # roi à mettre en rouge à la fin
    if final_board.is_checkmate(): mated = chess.square_name(final_board.king(final_board.turn))
    else: mated = G.get('mated_king') or chess.square_name(final_board.king(chess.BLACK if hero_side == 'w' else chess.WHITE))

    pov = G.get('pov', hero_side)
    ocam = G.get('outro_cam')
    if not ocam:
        focus = chess.parse_square(out[-1]['to']); kq = chess.parse_square(mated)
        fx = chess.square_file(focus) - 3.5
        if chess.square_distance(focus, kq) <= 3:      # cadrer entre la dernière pièce et le roi
            fx = (fx + chess.square_file(kq) - 3.5) / 2
        side = -1 if fx > 0 else 1
        az = (34 * side) if pov == 'w' else (180 - 34 * side)
        ocam = dict(sq=out[-1]['to'], off=[0.0, 0.62, 0.0], d=5.0, el=19, az=az, roll=3 * side, fov=44, drift=[-0.15, -4 * side])
        if chess.square_distance(focus, kq) <= 3:
            ocam['off'] = [round((chess.square_file(kq) - chess.square_file(focus)) / 2, 2), 0.62,
                           round(-(chess.square_rank(kq) - chess.square_rank(focus)) / 2, 2)]

    texts = G['texts']
    tl = dict(startFen=start_fen, beat=BEAT, beat0=P.snap(0.67, win=0.25)[0], duration=round(TS + 0.75, 3), musicIn=music_in,
              soundId=S['id'], soundWav=str(wav), pov=pov, heroSide=hero_side, matedKing=mated,
              introEnd=min(P.snap(T_FIRST - 0.45, win=0.2)[0], round(out[0]['t'] - 0.3, 4)), outroCam=ocam,
              outroT=outro_t, outroTextT=outro_text_t, tapeStop=TS, firstMoveT=out[0]['t'],
              pulses=[round(float(t) - 0.012, 4) for t, s in P.peaks if s >= 1.0],
              threat=threat, texts=texts, portrait=None,
              white=G.get('white'), black=G.get('black'), event=G.get('event'), result=G.get('result'), moves=out)
    if portrait:
        (ENGINE / 'assets').mkdir(exist_ok=True)
        shutil.copy(ROOT / portrait, ENGINE / 'assets' / 'portrait.png'); tl['portrait'] = 'assets/portrait.png'
    json.dump(tl, open(a.out, 'w'), indent=1, ensure_ascii=False)
    print(f"{len(out)} demi-coups de {out[0]['label']} à {out[-1]['label']} ; musique {music_in}–{music_in + TS:.2f} s ; "
          f"tempo {60 / BEAT:.0f} BPM ; vidéo {TS + 0.75:.2f} s")
    for m in out: print(f"  {m['t']:6.2f}s  {m['label']:16s} pic {m['peak']:.2f}")


if __name__ == '__main__':
    main()
