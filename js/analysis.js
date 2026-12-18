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
export function seeCapture(m) {
  // gain d'une capture : valeur prise - ce que l'adversaire reprend
  if (!m.captured) return 0;
  const after = boardOf(m.after);
  return VAL[m.captured] - see(after, sqIndex(m.to), other(m.color));
}
export const sqIndex = sq => (+sq[1] - 1) * 8 + (sq.charCodeAt(0) - 97);
export function material(fen, color) {
  let s = 0;
  for (const p of boardOf(fen)) if (p && p.t !== 'k') s += (p.c === color ? 1 : -1) * VAL[p.t];
  return s;
}

export function isSacrifice(m) {
  const before = boardOf(m.before), after = boardOf(m.after);
  const capVal = m.captured ? VAL[m.captured] : 0;
  const hb = hanging(before, m.color), ha = hanging(after, m.color);
  if (ha.gain - capVal < 2 || ha.gain < hb.gain) return null;
  // l'adversaire doit pouvoir réellement prendre (clouages)
  const target = sqName(ha.sq);
  const legal = new Chess(m.after).moves({ verbose: true }).some(x => x.to === target && x.captured);
  if (!legal) return null;
  return { sq: target, piece: after[ha.sq].t, gain: ha.gain - capVal };
}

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
    const wB = winFor(bestEv, c);
    const idx = P.lines.findIndex(l => sameMove(l.uci, m));
    const evAfter = idx >= 0 && A.src !== 't' ? lineEv(P.lines[idx]) : A.ev;
    const wA = winFor(evAfter, c);
    const loss = idx === 0 ? 0 : Math.max(0, wB - wA);
    const legalCount = new Chess(m.before).moves().length;
    const book = bookRun && i <= 40 && isBook(m.after);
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

    const gap = P.lines.length > 1 ? winFor(lineEv(P.lines[0]), c) - winFor(lineEv(P.lines[1]), c) : 0;
    const hadMate = bestEv.mate != null && (c === 'w' ? bestEv.mate > 0 : bestEv.mate < 0);
    let sac = null;
    if ((cls === 'best' || cls === 'excellent') && loss < 1.5 && wA >= 45 && (wB < 97 || gap >= 10 || hadMate) && !m.promotion && !m.san.includes('#')) {
      sac = isSacrifice(m);
      if (sac) cls = 'brilliant';
    }
    if (cls === 'best' && P.lines.length > 1 && !hadMate && !m.san.includes('#')) {
      const recapture = prev && prev.move.captured && prev.move.to === m.to;
      const freeCapture = m.captured && seeCapture(m) > 0;
      if (gap >= 15 && !recapture && !freeCapture) cls = 'great';
    }
    if (cls === 'mistake' || cls === 'blunder') {
      const oppErred = prev && prev.loss >= 10;
      if ((oppErred || hadMate) && wB >= 60 && wA >= 30) cls = 'miss';
    }
    const accLoss = ['best', 'brilliant', 'great', 'book', 'forced'].includes(cls) ? 0 : loss;
    const acc = accLoss <= 0 ? 100 : Math.min(100, Math.max(0, 103.1668100711649 * Math.exp(-0.04354415386753951 * accLoss) - 3.166924740191411 + 1));
    const phase = i >= endStart ? 'endgame' : i > midStart ? 'middlegame' : 'opening';
    list.push({ ply: i, move: m, cls, loss, accLoss, acc, wB, wA, evBefore: bestEv, evAfter: A.ev, best, sac, phase, idx });
  }

  // précision (méthode Lichess : moyenne pondérée par la volatilité + moyenne harmonique)
  const ws = positions.map(p => winPct(p.ev));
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
    const hm = mine.length / mine.reduce((s, o) => s + 1 / Math.max(1, o.x.acc), 0);
    accuracy[col] = (wm + hm) / 2;
    const real = mine.filter(o => o.x.cls !== 'book' && o.x.cls !== 'forced');
    elo[col] = real.length >= 5 ? eloFromAccuracy(accuracy[col]) : null;
    phases[col] = {};
    for (const ph of ['opening', 'middlegame', 'endgame']) {
      const inPh = mine.filter(o => o.x.phase === ph);
      if (!inPh.length) continue;
      const a = inPh.reduce((s, o) => s + o.x.acc, 0) / inPh.length;
      phases[col][ph] = a >= 95 ? 'best' : a >= 85 ? 'excellent' : a >= 70 ? 'good' : a >= 55 ? 'inaccuracy' : a >= 40 ? 'mistake' : 'blunder';
    }
    acpl[col] = real.length ? real.reduce((s, o) => s + o.x.accLoss, 0) / real.length : 0;
  }
  return { moves: list, accuracy, counts, elo, phases, midStart, endStart, avgLoss: acpl };
}

// Elo estimé à partir de la précision (barème volontairement grossier)
const ELO_TABLE = [[0, 100], [40, 250], [50, 450], [60, 750], [70, 1050], [75, 1250], [80, 1500], [85, 1800], [90, 2150], [94, 2500], [97, 2800], [100, 3100]];
export function eloFromAccuracy(a) {
  if (a == null) return null;
  for (let k = 1; k < ELO_TABLE.length; k++) {
    const [a1, e1] = ELO_TABLE[k], [a0, e0] = ELO_TABLE[k - 1];
    if (a <= a1) return Math.round((e0 + ((a - a0) / (a1 - a0)) * (e1 - e0)) / 50) * 50;
  }
  return 3100;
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
  const wB = winFor(P.ev, c);
  const idx = P.lines.findIndex(l => sameMove(l.uci, m));
  const wA = winFor(idx >= 0 ? lineEv(P.lines[idx]) : evAfter, c);
  const loss = idx === 0 ? 0 : Math.max(0, wB - wA);
  const cls = idx === 0 ? 'best' : loss < 2 ? 'excellent' : loss < 5 ? 'good' : loss < 10 ? 'inaccuracy' : loss < 20 ? 'mistake' : 'blunder';
  return { cls, loss, wA, wB };
}
