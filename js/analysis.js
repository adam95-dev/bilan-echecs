// Analyse d'une partie : évaluations, classification des coups, précision, Elo estimé, phases.
import { Chess } from './chess.js';
import { winPct, winFor, other, PIECE } from './util.js';
import { cloudEval } from './engine.js';
import { isBook } from './openings.js';

// ---- Lecture du PGN -----------------------------------------------------
export function parsePgn(pgn) {
  const ch = new Chess();
  ch.loadPgn(pgn);
  const headers = ch.getHeaders ? ch.getHeaders() : ch.header();
  const moves = ch.history({ verbose: true }).map(m => ({
    san: m.san, uci: m.lan, from: m.from, to: m.to, piece: m.piece, captured: m.captured,
    promotion: m.promotion, color: m.color, before: m.before, after: m.after, flags: m.flags,
  }));
  const startFen = moves.length ? moves[0].before : ch.fen();
  const body = pgn.replace(/\[[^\]]*\]\s*\n/g, '');
  const clocks = [...body.matchAll(/\[%clk\s+([\d:.]+)\]/g)].map(x => x[1]);
  if (clocks.length === moves.length) moves.forEach((m, i) => { m.clock = clocks[i]; });
  return { headers, moves, startFen };
}

// ---- Outils sur les coups ------------------------------------------------
const FILES = 'abcdefgh';
export const sqName = i => FILES[i % 8] + (((i / 8) | 0) + 1);

// UCI -> objet coup chess.js (gère le roque noté « roi prend tour »)
export function playUci(ch, uci) {
  let from = uci.slice(0, 2), to = uci.slice(2, 4);
  const p = ch.get(from);
  if (p && p.type === 'k') {
    const fix = { e1h1: 'g1', e1a1: 'c1', e8h8: 'g8', e8a8: 'c8' }[from + to];
    if (fix) to = fix;
  }
  try { return ch.move({ from, to, promotion: uci[4] || 'q' }); } catch { return null; }
}
export function pvToSan(fen, pv, max = 10) {
  const ch = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    const m = playUci(ch, u);
    if (!m) break;
    out.push(m);
  }
  return out;
}
export const sameMove = (uci, m) => !!uci && uci.slice(0, 4) === m.uci.slice(0, 4) ||
  (!!uci && m.flags.includes('k') && uci.slice(0, 2) === m.from && uci.slice(2, 4) === (m.color === 'w' ? 'h1' : 'h8')) ||
  (!!uci && m.flags.includes('q') && uci.slice(0, 2) === m.from && uci.slice(2, 4) === (m.color === 'w' ? 'a1' : 'a8'));

export function terminal(fen) {
  const ch = new Chess(fen);
  if (ch.isCheckmate()) return { term: ch.turn() === 'w' ? '0-1' : '1-0' };
  if (ch.isStalemate() || ch.isInsufficientMaterial()) return { term: '1/2' };
  return null;
}

export const lineEv = l => (l ? (l.mate != null ? { mate: l.mate } : { cp: l.cp }) : null);

// ---- Analyse de toutes les positions -------------------------------------
export async function analysePositions(parsed, engine, { depth = 16, movetime = 2500, useCloud = true, onProgress, signal, cached } = {}) {
  const fens = [parsed.startFen, ...parsed.moves.map(m => m.after)];
  const out = cached && cached.length === fens.length ? cached.slice() : new Array(fens.length).fill(null);
  let cloudMisses = 0, cloudOff = !useCloud;
  if (out.some(x => !x)) await engine.newGame();
  for (let i = 0; i < fens.length; i++) {
    if (signal?.aborted) throw new DOMException('Analyse interrompue', 'AbortError');
    if (out[i]) continue;
    const fen = fens[i];
    const term = terminal(fen);
    if (term) { out[i] = { ev: term, lines: [], src: 't', depth: 0 }; onProgress?.(i + 1, fens.length, out); continue; }
    let res = null;
    if (!cloudOff && i <= 30 && cloudMisses < 2) {
      const c = await cloudEval(fen, 2);
      if (c.lines?.length) { res = { lines: c.lines, depth: c.depth, src: 'c' }; cloudMisses = 0; }
      else if (c.miss) cloudMisses++;
      else cloudOff = true;
    }
    if (!res) {
      const job = engine.analyse(fen, { depth, movetime, multipv: 2 });
      const abort = () => job.cancel();
      signal?.addEventListener('abort', abort, { once: true });
      const r = await job.promise;
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) throw new DOMException('Analyse interrompue', 'AbortError');
      res = { lines: r.lines, depth: r.depth, src: 's' };
    }
    const lines = res.lines.slice(0, 2).map(l => {
      const o = { uci: l.uci, pv: l.pv.slice(0, 12) };
      if (l.mate != null) o.mate = l.mate; else o.cp = l.cp;
      return o;
    });
    out[i] = { ev: lineEv(lines[0]) || { cp: 0 }, lines, src: res.src, depth: res.depth };
    onProgress?.(i + 1, fens.length, out);
  }
  return out;
}

// ---- Échange statique (SEE) : détection des pièces en prise et sacrifices ----
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KG = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function boardOf(fen) {
  const b = new Array(64).fill(null);
  fen.split(' ')[0].split('/').forEach((row, ri) => {
    let f = 0;
    const r = 7 - ri;
    for (const ch of row) {
      if (/\d/.test(ch)) f += +ch;
      else { b[r * 8 + f] = { t: ch.toLowerCase(), c: ch === ch.toUpperCase() ? 'w' : 'b' }; f++; }
    }
  });
  return b;
}
function attackersOf(b, sq, color) {
  const res = [];
  const f = sq % 8, r = (sq / 8) | 0;
  const at = (ff, rr) => (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 ? rr * 8 + ff : -1);
  const pr = color === 'w' ? r - 1 : r + 1;
  for (const df of [-1, 1]) { const s = at(f + df, pr); if (s >= 0 && b[s]?.c === color && b[s].t === 'p') res.push(s); }
  for (const [df, dr] of KN) { const s = at(f + df, r + dr); if (s >= 0 && b[s]?.c === color && b[s].t === 'n') res.push(s); }
  for (const [df, dr] of KG) { const s = at(f + df, r + dr); if (s >= 0 && b[s]?.c === color && b[s].t === 'k') res.push(s); }
  for (const [dirs, kinds] of [[DIAG, 'bq'], [ORTH, 'rq']]) {
    for (const [df, dr] of dirs) {
      let ff = f + df, rr = r + dr;
      while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
        const p = b[rr * 8 + ff];
        if (p) { if (p.c === color && kinds.includes(p.t)) res.push(rr * 8 + ff); break; }
        ff += df; rr += dr;
      }
    }
  }
  return res;
}
// gain matériel (en pions) pour `side` qui commence les captures sur `sq`
function see(b, sq, side, depth = 0) {
  const target = b[sq];
  if (!target || depth > 12) return 0;
  const atts = attackersOf(b, sq, side).sort((x, y) => VAL[b[x].t] - VAL[b[y].t]);
  for (const a of atts) {
    const piece = b[a];
    if (piece.t === 'k' && attackersOf(b, sq, other(side)).length) continue;
    const nb = b.slice();
    nb[sq] = piece; nb[a] = null;
    return Math.max(0, VAL[target.t] - see(nb, sq, other(side), depth + 1));
  }
  return 0;
}
// pièce (≥ cavalier) de `color` la plus exposée : { gain, sq }
export function hanging(b, color, minVal = 3) {
  let best = { gain: 0, sq: -1 };
  for (let s = 0; s < 64; s++) {
    const p = b[s];
    if (p && p.c === color && p.t !== 'k' && VAL[p.t] >= minVal) {
      const g = see(b, s, other(color));
      if (g > best.gain) best = { gain: g, sq: s };
    }
  }
  return best;
}
// cible attaquée par `color` (gain SEE > 0) : { gain, sq }
export function threats(b, color) {
  let best = { gain: 0, sq: -1 };
  for (let s = 0; s < 64; s++) {
    const p = b[s];
    if (p && p.c !== color && p.t !== 'k') {
      const g = see(b, s, color);
      if (g > best.gain) best = { gain: g, sq: s };
    }
  }
  return best;
}
export const sqIndex = sq => (+sq[1] - 1) * 8 + (sq.charCodeAt(0) - 97);
export function material(fen, color) {
  let s = 0;
  for (const p of boardOf(fen)) if (p && p.t !== 'k') s += (p.c === color ? 1 : -1) * VAL[p.t];
  return s;
}

// Sacrifice « statique » : après le coup, une pièce reste en prise (l'adversaire peut la prendre).
// `prevFen` = position après notre coup précédent : une pièce déjà offerte au coup d'avant ne compte pas deux fois.
export function isSacrifice(m, prevFen) {
  const before = boardOf(m.before), after = boardOf(m.after);
  const capVal = m.captured ? VAL[m.captured] : 0;
  const hb = hanging(before, m.color), ha = hanging(after, m.color);
  // une pièce offerte contre au mieux 2 pions (ex. Cxb5 cxb5) compte aussi
  if (ha.gain < 2 || ha.gain - capVal < 1) return null;
  const target = sqName(ha.sq);
  // La pièce jouée reste en prise : sacrifice, même si le coup sauve aussi une pièce plus grosse
  // (ex. Fxg3 qui prend le pion qui attaquait la dame : brillant sur Chess.com).
  // Une autre pièce laissée en prise alors que plus gros était menacé : on limite juste les dégâts.
  if (target !== m.to && ha.gain < hb.gain) return null;
  // Une pièce déjà menacée qu'on laisse en prise pour contre-attaquer n'est pas un sacrifice pour
  // Chess.com (« Counterattacking while ignoring the threat » : coup bon ou meilleur, pas brillant)
  if (target !== m.to) {
    const p = before[ha.sq];
    if (p && p.c === m.color && p.t === after[ha.sq].t && see(before, ha.sq, other(m.color)) >= 2) return null;
  }
  if (prevFen && target !== m.to) {
    const pb = boardOf(prevFen), p = pb[ha.sq];
    if (p && p.c === m.color && p.t === after[ha.sq].t && see(pb, ha.sq, other(m.color)) >= 2) return null;
  }
  // l'adversaire doit pouvoir réellement prendre (clouages)
  const legal = new Chess(m.after).moves({ verbose: true }).some(x => x.to === target && x.captured);
  if (!legal) return null;
  return { sq: target, piece: after[ha.sq].t, gain: ha.gain - capVal };
}

// Bilan matériel d'une suite (coups UCI joués depuis `fen`), pour le camp `c`.
// On suit la séquence tant qu'il y a des prises, et on s'arrête après deux coups calmes d'affilée.
export function lineMaterial(fen, ucis, c) {
  const ch = new Chess(fen);
  const start = material(fen, c);
  const lost = [], won = [];
  let calm = 1, last = null;
  for (const u of ucis) {
    const mv = playUci(ch, u);
    if (!mv) break;
    last = mv;
    if (mv.captured) { (mv.color === c ? won : lost).push({ t: mv.captured, sq: mv.to }); calm = 1; }
    else if (--calm < 0) { last = null; break; }
  }
  // suite coupée en plein échange : on ne peut pas conclure
  if (last && last.captured && last.color !== c) return null;
  return { delta: material(ch.fen(), c) - start, lost, won };
}

// Sacrifice « dynamique » : dans la suite de Stockfish, le joueur cède une pièce de son plein gré
// (l'autre bon coup de la position, lui, ne perdait pas ce matériel).
export function pvSacrifice(m, playedPv, altPv) {
  if (!playedPv?.length) return null;
  const c = m.color;
  // la réponse attendue de l'adversaire doit être de prendre une pièce (pas un pion)
  const ch = new Chess(m.after);
  const reply = playedPv[1] ? playUci(ch, playedPv[1]) : null;
  if (!reply?.captured || reply.captured === 'p') return null;
  const pl = lineMaterial(m.before, playedPv, c);
  if (!pl || pl.delta > -1) return null;
  const pieces = pl.lost.filter(x => x.t !== 'p').sort((a, b) => VAL[b.t] - VAL[a.t]);
  // pièces données moins pièces gagnées (un échange cavalier contre fou n'est pas un sacrifice)
  const net = pieces.reduce((s, x) => s + VAL[x.t], 0) - pl.won.filter(x => x.t !== 'p').reduce((s, x) => s + VAL[x.t], 0);
  if (!pieces.length || net < 2) return null;
  // plus loin dans la suite, on reprend tranquillement le matériel (ex. 13...O-O Fxc6 Dxd4+ … bxc6) :
  // une pièce qu'on peut reprendre n'est pas sacrifiée
  const end = settledMaterial(m.before, playedPv, c);
  if (end != null && end >= pl.delta + 2) return null;
  // la pièce prise était déjà en prise avant le coup, à la même case : elle était perdue de toute façon
  const bb = boardOf(m.before), lostSq = sqIndex(pieces[0].sq);
  if (pieces[0].sq !== m.to && bb[lostSq]?.c === c && bb[lostSq].t === pieces[0].t && see(bb, lostSq, other(c)) >= 2) return null;
  // sans autre ligne pour comparer : une pièce déjà en prise avant le coup était perdue de toute façon
  if (!altPv?.length && hanging(boardOf(m.before), c).gain >= 2) return null;
  return { sq: pieces[0].sq, piece: pieces[0].t, gain: -pl.delta, taken: true };
}

// Matériel du camp `c` à la fin d'une suite de Stockfish (12 demi-coups au plus), pris au dernier
// moment calme : pas au milieu d'un échange. null si la suite est trop courte pour conclure.
export function settledMaterial(fen, ucis, c) {
  const ch = new Chess(fen);
  const start = material(fen, c);
  const steps = [];
  for (const u of (ucis || []).slice(0, 12)) {
    const mv = playUci(ch, u);
    if (!mv) break;
    steps.push({ mv, mat: material(ch.fen(), c) - start });
  }
  for (let k = steps.length - 1; k >= 0; k--) {
    const next = steps[k + 1];
    if (next ? next.mv.captured : steps[k].mv.captured && steps[k].mv.color !== c) continue;
    return k >= 1 ? steps[k].mat : null;
  }
  return null;
}

// Pièce « donnée » parce qu'on n'avait pas le choix : d'après Stockfish, l'autre bon coup de la position
// perd lui aussi ce matériel (pièce piégée ou déjà en prise). Ce n'est pas un sacrifice pour Chess.com.
export function lostAnyway(m, sac, altPv) {
  if (!altPv?.length) return false;
  const end = settledMaterial(m.before, altPv, m.color);
  if (end == null || end > -sac.gain + (sac.gain >= 3 ? 1 : 0)) return false;
  // la pièce jouée était déjà en prise avant le coup : elle était perdue de toute façon
  if (see(boardOf(m.before), sqIndex(m.from), other(m.color)) >= 2) return true;
  // l'autre coup est lui-même un sacrifice (pièce prise là où elle vient d'aller) : on avait le choix
  const ca = new Chess(m.before);
  const a1 = playUci(ca, altPv[0]);
  const a2 = a1 && altPv[1] ? playUci(ca, altPv[1]) : null;
  return !(a2?.captured && a2.captured !== 'p' && a2.to === a1.to);
}

// Version des règles des coups brillants, comptés dans les résumés de la liste des parties.
// La changer refait ces résumés, et réanalyse les parties dont les évaluations ne sont plus gardées :
// inutile pour les autres catégories, recalculées à chaque ouverture d'une partie.
export const CLASSIF_VERSION = 6;

// Précision (recalée le 21/12/2026 sur 34 parties à précision Chess.com) : sévérité par coup, poids de
// la moyenne pondérée, plancher de la moyenne harmonique.
const ACC_K = 0.08, ACC_MIX = 0.4, ACC_FLOOR = 25;
// Courbe des « points espérés » pour classer les coups : plus plate que celle de Lichess (0,00368),
// comme Chess.com pour des joueurs de club. Un avantage de +5 n'y vaut pas une partie gagnée, donc
// lâcher une pièce en position gagnante coûte plus. Réglée sur 8 bilans Chess.com du user.
const EP_K = 0.003;

// ---- Phases de jeu --------------------------------------------------------
function phaseInfo(fen) {
  const b = boardOf(fen);
  let mm = 0, w1 = 0, b8 = 0;
  b.forEach((p, i) => {
    if (!p) return;
    if (p.t !== 'p' && p.t !== 'k') mm++;
    if (i < 8 && p.c === 'w') w1++;
    if (i >= 56 && p.c === 'b') b8++;
  });
  return { mm, sparse: w1 < 4 || b8 < 4 };
}

// ---- Construction du bilan ---------------------------------------------
export function buildReview(parsed, positions) {
  const moves = parsed.moves;
  const list = [];
  let bookRun = true;
  const fens = [parsed.startFen, ...moves.map(m => m.after)];

  // phases
  let midStart = Infinity, endStart = Infinity;
  fens.forEach((f, i) => {
    const ph = phaseInfo(f);
    if (midStart === Infinity && (ph.mm <= 10 || ph.sparse || i >= 30)) midStart = i;
    if (endStart === Infinity && ph.mm <= 6) endStart = i;
  });

  for (let i = 1; i <= moves.length; i++) {
    const m = moves[i - 1];
    const P = positions[i - 1], A = positions[i];
    const c = m.color;
    const best = P.lines[0];
    const bestEv = P.ev;
    const wB = winFor(bestEv, c, EP_K);
    const idx = P.lines.findIndex(l => sameMove(l.uci, m));
    const evAfter = idx >= 0 && A.src !== 't' ? lineEv(P.lines[idx]) : A.ev;
    const wA = winFor(evAfter, c, EP_K);
    const loss = idx === 0 ? 0 : Math.max(0, wB - wA);
    const legalCount = new Chess(m.before).moves().length;
    // Une ouverture répertoriée mais qui perd beaucoup (2...f6 ?!) n'est pas de la théorie pour Chess.com
    const book = bookRun && i <= 40 && isBook(m.after) && loss < 10;
    if (!book) bookRun = false;
    const prev = list[i - 2];

    let cls;
    if (book) cls = 'book';
    else if (legalCount === 1) cls = 'forced';
    else if (idx === 0 || (idx > 0 && JSON.stringify(lineEv(P.lines[idx])) === JSON.stringify(lineEv(P.lines[0])))) cls = 'best';
    else if (loss < 2) cls = 'excellent';
    else if (loss < 5) cls = 'good';
    else if (loss < 10) cls = 'inaccuracy';
    else if (loss < 20) cls = 'mistake';
    else cls = 'blunder';

    const gap = P.lines.length > 1 ? winFor(lineEv(P.lines[0]), c, EP_K) - winFor(lineEv(P.lines[1]), c, EP_K) : 0;
    const hadMate = bestEv.mate != null && (c === 'w' ? bestEv.mate > 0 : bestEv.mate < 0);
    // « l'autre » bon coup : la 2e ligne si on a joué la 1re, sinon la 1re
    const alt = P.lines.length > 1 ? (idx === 0 ? P.lines[1] : P.lines[0]) : null;
    const wAlt = alt ? winFor(lineEv(alt), c, EP_K) : null;
    const crushingAnyway = !hadMate && (wAlt != null ? wAlt >= 90 : wB >= 95);
    // Pas de brillant quand on gagnait de toute façon : l'autre coup garde ≈ +7 (Chess.com compte
    // brillants 11...Dxa3 à +5,2 et 16...Ce2+ à +5,3), ou un sacrifice qui mate alors qu'un autre coup
    // matait aussi
    const altEv = alt ? lineEv(alt) : null;
    const altMates = !!altEv && altEv.mate != null && (c === 'w' ? altEv.mate > 0 : altEv.mate < 0);
    const wonAnyway = hadMate ? altMates : crushingAnyway;
    // L'autre bon coup joue le même sacrifice un peu plus tard (5.Cxg6 après 5.Fb5+ c6) : rien d'unique
    const sameIdeaLater = !!alt?.pv && wAlt >= wB - 5 && alt.pv.some((u, k) => k >= 2 && k % 2 === 0 && sameMove(u, m));
    let sac = null;
    // Pas de brillant pour un coup joué en échec : parer l'échec en donnant une pièce, c'est forcé
    const inCheck = new Chess(m.before).inCheck();
    if ((cls === 'best' || cls === 'excellent') && loss < 2 && wA >= 45 && !wonAnyway && !sameIdeaLater && !inCheck && !m.promotion && !m.san.includes('#')) {
      const playedPv = idx >= 0 ? P.lines[idx].pv : (A.lines?.[0] ? [m.uci, ...A.lines[0].pv] : null);
      sac = isSacrifice(m, i >= 2 ? fens[i - 2] : null) || pvSacrifice(m, playedPv, alt?.pv);
      if (sac && lostAnyway(m, sac, alt?.pv)) sac = null;
      if (sac) cls = 'brilliant';
    }
    // « Très bon coup » (comme sur Chess.com) : le seul bon coup de la position. Tous les autres
    // seraient une gaffe : le 2e meilleur coup perd ≥ 20 % de chances de gain. Réglé sur de vrais
    // bilans Chess.com : les reprises forcées et les mats comptent aussi, pas les coups quand on
    // gagne de toute façon.
    const punish = !!prev && prev.loss >= 10;
    // un mat n'est pas un « très bon coup » quand l'autre coup gagnait aussi nettement
    const altWinsToo = hadMate && alt && winFor(lineEv(alt), c) >= 80;
    if (cls === 'best' && P.lines.length > 1 && wA >= 30 && !crushingAnyway && !altWinsToo && gap >= 20) cls = 'great';
    // « Coup manqué » : on était mieux et on laisse passer l'occasion sans pour autant se mettre en
    // danger (ou sans punir l'erreur adverse), ou bien on rate un mat forcé.
    const keepsMate = evAfter.mate != null && (c === 'w' ? evAfter.mate > 0 : evAfter.mate < 0);
    if (cls === 'mistake' || cls === 'blunder') {
      const oppErred = prev && prev.loss >= 10;
      if (wB >= 60 && (wA >= 45 || (oppErred && wA >= 30))) cls = 'miss';
    }
    if (hadMate && !keepsMate && loss >= 5 && ['good', 'inaccuracy', 'mistake', 'blunder'].includes(cls)) cls = 'miss';
    const accLoss = ['best', 'brilliant', 'great', 'book', 'forced'].includes(cls) ? 0 : loss;
    // précision du coup : formule de Lichess, plus sévère (constante recalée sur la précision Chess.com de 24 parties)
    const acc = accLoss <= 0 ? 100 : Math.min(100, Math.max(0, 103.1668100711649 * Math.exp(-ACC_K * accLoss) - 3.166924740191411 + 1));
    const phase = i >= endStart ? 'endgame' : i > midStart ? 'middlegame' : 'opening';
    list.push({ ply: i, move: m, cls, loss, accLoss, acc, wB, wA, evBefore: bestEv, evAfter: A.ev, best, sac, phase, idx, punish });
  }

  // précision : moyenne pondérée par la volatilité et moyenne harmonique, comme Lichess, mais dosées
  // pour coller à Chess.com (24 parties du user : écart moyen 9,7 → 5,8 points, 7 en validation croisée)
  const ws = positions.map(p => winPct(p.ev, EP_K));
  const n = list.length;
  const win = Math.min(8, Math.max(2, Math.floor(n / 10)));
  const weights = [];
  for (let k = 0; k < Math.max(0, win - 2) && weights.length < n; k++) weights.push(stdev(ws.slice(0, win)));
  for (let k = 0; k + win <= ws.length && weights.length < n; k++) weights.push(stdev(ws.slice(k, k + win)));
  while (weights.length < n) weights.push(1);
  const accuracy = {}, counts = {}, elo = {}, phases = {}, acpl = {};
  for (const col of ['w', 'b']) {
    const mine = list.map((x, k) => ({ x, w: Math.min(12, Math.max(0.5, weights[k])) })).filter(o => o.x.move.color === col);
    counts[col] = {};
    mine.forEach(o => { counts[col][o.x.cls] = (counts[col][o.x.cls] || 0) + 1; });
    if (!mine.length) { accuracy[col] = null; elo[col] = null; phases[col] = {}; continue; }
    const wm = mine.reduce((s, o) => s + o.x.acc * o.w, 0) / mine.reduce((s, o) => s + o.w, 0);
    const hm = mine.length / mine.reduce((s, o) => s + 1 / Math.max(ACC_FLOOR, o.x.acc), 0);
    accuracy[col] = ACC_MIX * wm + (1 - ACC_MIX) * hm;
    const real = mine.filter(o => o.x.cls !== 'book' && o.x.cls !== 'forced');
    elo[col] = real.length >= 5 ? eloFromAccuracy(accuracy[col], +parsed.headers?.[col === 'w' ? 'WhiteElo' : 'BlackElo'] || 0) : null;
    phases[col] = {};
    for (const ph of ['opening', 'middlegame', 'endgame']) {
      const inPh = mine.filter(o => o.x.phase === ph);
      if (!inPh.length) continue;
      const a = inPh.reduce((s, o) => s + o.x.acc, 0) / inPh.length;
      // seuils équivalents aux anciens (95/85/70/55/40) avec la nouvelle précision par coup
      phases[col][ph] = a >= 91 ? 'best' : a >= 75 ? 'excellent' : a >= 54 ? 'good' : a >= 35 ? 'inaccuracy' : a >= 20 ? 'mistake' : 'blunder';
    }
    acpl[col] = real.length ? real.reduce((s, o) => s + o.x.accLoss, 0) / real.length : 0;
  }
  return { moves: list, accuracy, counts, elo, phases, midStart, endStart, avgLoss: acpl };
}

// Note de partie (le « classement de la partie » de Chess.com) estimée à partir de la précision.
// Recalée le 21/12/2026 sur 12 bilans Chess.com du user : à précision égale, Chess.com ne donne jamais
// plus que l'Elo du joueur + 750 environ (97 % → 1500 pour un joueur à 740).
const ELO_TABLE = [[0, 100], [40, 100], [55, 250], [65, 400], [71, 600], [75, 880], [80, 1220], [85, 1480], [90, 1700], [94, 2000], [97, 2400], [100, 2900]];
const ELO_CAP = 750;
export function eloFromAccuracy(a, rating) {
  if (a == null) return null;
  let e = ELO_TABLE[ELO_TABLE.length - 1][1];
  for (let k = 1; k < ELO_TABLE.length; k++) {
    const [a1, e1] = ELO_TABLE[k], [a0, e0] = ELO_TABLE[k - 1];
    if (a <= a1) { e = e0 + ((a - a0) / (a1 - a0)) * (e1 - e0); break; }
  }
  if (rating > 0) e = Math.min(e, rating + ELO_CAP);
  return Math.max(100, Math.round(e / 50) * 50);
}

function stdev(a) {
  if (!a.length) return 0.5;
  const m = a.reduce((s, x) => s + x, 0) / a.length;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length);
}

export { VAL, PIECE };

// Classification rapide d'un coup hors partie (variantes, « Réessayer »).
// P = { ev, lines } de la position avant le coup, evAfter = évaluation après.
export function quickClass(m, P, evAfter) {
  const c = m.color;
  const wB = winFor(P.ev, c, EP_K);
  const idx = P.lines.findIndex(l => sameMove(l.uci, m));
  const wA = winFor(idx >= 0 ? lineEv(P.lines[idx]) : evAfter, c, EP_K);
  const loss = idx === 0 ? 0 : Math.max(0, wB - wA);
  const cls = idx === 0 ? 'best' : loss < 2 ? 'excellent' : loss < 5 ? 'good' : loss < 10 ? 'inaccuracy' : loss < 20 ? 'mistake' : 'blunder';
  return { cls, loss, wA, wB };
}
