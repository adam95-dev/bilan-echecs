#!/usr/bin/env python3
"""Fabrique une vidéo complète : plan calé sur les pics -> rendu 3D -> mixage -> encodage.

    python3 pipeline/make_edit.py games/<partie>.json <id du son> [--preview] [--date AAAA-MM-JJ]

--preview ne rend qu'une image toutes les 15 (planche de contrôle work/preview.png, quelques minutes).
Sorties dans out/ : <date>_<partie>.mp4 (avec musique), <date>_<partie>_sans_musique.mp4,
<date>_<partie>.txt (description + hashtags, à coller tel quel), <date>_<partie>.json (infos)
et work/sheet.png (planche de contrôle, une image par seconde).
"""
import argparse, datetime, json, math, os, shutil, subprocess, sys
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
PIPE, ENGINE, WORK, OUT = ROOT / 'pipeline', ROOT / 'engine', ROOT / 'work', ROOT / 'out'
FPS = 30


def run(*cmd, **kw):
    print('$', ' '.join(map(str, cmd)), flush=True)
    subprocess.run(list(map(str, cmd)), check=True, **kw)


def render(dst, frames, jobs):
    if dst.exists(): shutil.rmtree(dst)
    chunks = [frames[i::jobs] for i in range(jobs)]
    procs = []
    for c in chunks:
        if not c: continue
        procs.append(subprocess.Popen(['node', ENGINE / 'render.js', dst, '--frames', ','.join(map(str, c))]))
    if any(p.wait() for p in procs): raise SystemExit('échec du rendu')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('game'); ap.add_argument('sound')
    ap.add_argument('--preview', action='store_true')
    ap.add_argument('--reuse-frames', action='store_true', help='reprend après un rendu déjà complet (mixage et encodage seulement)')
    ap.add_argument('--date', default=datetime.datetime.now(ZoneInfo('Europe/Paris')).strftime('%Y-%m-%d'))
    ap.add_argument('--jobs', type=int, default=max(1, min(3, (os.cpu_count() or 2) // 2)))
    a = ap.parse_args()
    WORK.mkdir(exist_ok=True); OUT.mkdir(exist_ok=True)
    game = json.load(open(a.game)); gid = Path(a.game).stem

    run(sys.executable, PIPE / 'plan.py', a.game, a.sound)
    tl = json.load(open(ENGINE / 'timeline.json'))
    n = math.ceil(tl['duration'] * FPS)

    if a.preview:
        frames = list(range(0, n, 15))
        render(WORK / 'preview', frames, a.jobs)
        run(sys.executable, PIPE / 'sheet.py', WORK / 'preview', WORK / 'preview.png', 10, 216)
        print('planche de contrôle :', WORK / 'preview.png'); return

    have = len(list((WORK / 'frames').glob('*.jpg'))) if (WORK / 'frames').exists() else 0
    if not (a.reuse_frames and have == n): render(WORK / 'frames', list(range(n)), a.jobs)
    # planche de contrôle : une image par seconde
    sheet = WORK / 'sheet_frames'
    if sheet.exists(): shutil.rmtree(sheet)
    sheet.mkdir()
    for i in range(0, n, FPS): shutil.copy(WORK / 'frames' / f'{i:05d}.jpg', sheet / f'{i:05d}.jpg')
    run(sys.executable, PIPE / 'sheet.py', sheet, WORK / 'sheet.png', 10, 216)

    run(sys.executable, PIPE / 'mix.py', WORK / 'mix.wav', 1)
    run(sys.executable, PIPE / 'mix.py', WORK / 'mix_sfx.wav', 0)
    base = OUT / f'{a.date}_{gid}'
    for wav, suffix in [(WORK / 'mix.wav', ''), (WORK / 'mix_sfx.wav', '_sans_musique')]:
        run('ffmpeg', '-v', 'error', '-y', '-framerate', FPS, '-i', WORK / 'frames' / '%05d.jpg', '-i', wav,
            '-c:v', 'libx264', '-crf', 19, '-maxrate', '12M', '-bufsize', '24M', '-preset', 'slow', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', f'{base}{suffix}.mp4')

    snd = next(s for s in json.load(open(ROOT / 'sounds' / 'sounds.json'))['sounds'] if s['id'] == a.sound)
    tags = ' '.join('#' + h.lstrip('#') for h in game['hashtags'][:5])
    Path(f'{base}.txt').write_text(f"{game['caption']} {tags}\n", encoding='utf-8')     # texte à coller tel quel dans TikTok
    info = dict(date=a.date, game=gid, title=' / '.join(game['texts']['title']), white=game.get('white'), black=game.get('black'),
                event=game.get('event'), sound=a.sound, sound_title=snd['title'], music_in=tl['musicIn'],
                duration=tl['duration'], caption=f"{game['caption']} {tags}",
                files=dict(video=f'{base.name}.mp4', video_sans_musique=f'{base.name}_sans_musique.mp4', description=f'{base.name}.txt'))
    json.dump(info, open(f'{base}.json', 'w'), indent=1, ensure_ascii=False)
    print('vidéo :', f'{base}.mp4'); print(info['caption'])
    print(f"son : {snd['title']} (la vidéo commence à {tl['musicIn']:.2f} s du son)")


if __name__ == '__main__':
    main()
