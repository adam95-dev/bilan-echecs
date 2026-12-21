// Résumé d'une partie analysée : ce qu'il faut pour la liste des parties et les statistiques,
// sans garder toutes les évaluations (celles-ci restent dans le stockage « analyses »).
import { CLASSIF_VERSION, eloFromAccuracy, boardOf, hanging, sqName } from './analysis.js';
import { nameAt } from './openings.js';

const BADS = new Set(['mistake', 'blunder', 'miss']);

// Version du format des résumés : la changer les refait à partir des analyses gardées (sans Stockfish).
export const SUM_VERSION = 1;
// Résumé à jour (ou partie sans aucun coup, marquée « empty »).
export const sumOk = s => !!s && (s.empty || !!s.counts) && s.v === CLASSIF_VERSION && s.sv === SUM_VERSION;

// "0:09:41.3" → 581.3 secondes
export function clockSec(s) {
  if (!s) return null;
  return s.split(':').map(Number).reduce((a, x) => a * 60 + x, 0);
}
// "600+5" → 600 ; partie quotidienne ("1/259200") → null
export function baseTime(tc) {
  if (!tc || tc.includes('/')) return null;
  return +tc.split('+')[0] || null;
}

// Précision Chess.com de la partie, si elle y a été analysée : { w, b } ou null
export const ccAcc = g => (g?.accuracies && g.accuracies.white != null && g.accuracies.black != null
  ? { w: +g.accuracies.white, b: +g.accuracies.black } : null);

export function summaryOf(game, parsed, positions, R) {
  const cc = ccAcc(game);
  const base = baseTime(game.timeControl);
  const n = { w: 0, b: 0 }, err = { w: {}, b: {} };
  const phSum = { w: {}, b: {} }, phN = { w: {}, b: {} };
  for (const r of R.moves) {
    const c = r.move.color;
    if (r.cls !== 'book' && r.cls !== 'forced') n[c]++;
    phSum[c][r.phase] = (phSum[c][r.phase] || 0) + r.acc;
    phN[c][r.phase] = (phN[c][r.phase] || 0) + 1;
    if (!BADS.has(r.cls)) continue;
    const e = err[c];
    const add = k => { e[k] = (e[k] || 0) + 1; };
    add(r.phase);
    const A = positions[r.ply];
    const hadMate = r.evBefore?.mate != null && (c === 'w' ? r.evBefore.mate > 0 : r.evBefore.mate < 0);
    const mated = A?.ev?.mate != null && (c === 'w' ? A.ev.mate < 0 : A.ev.mate > 0);
    if (hadMate) add('mateMissed');
    if (mated) add('mateAllowed');
    if (r.cls === 'miss') add('missedWin');
    // pièce laissée en prise : la meilleure réponse de l'adversaire la prend
    const h = hanging(boardOf(r.move.after), c);
    const reply = A?.lines?.[0]?.uci;
    if (h.gain >= 2 && reply && reply.slice(2, 4) === sqName(h.sq)) add('hanging');
    // erreur sous la pression de la pendule (moins de 10 % du temps, au moins 20 s)
    const t = clockSec(r.move.clock);
    if (base && t != null && t < Math.max(20, base * 0.1)) add('time');
  }
  const ph = { w: {}, b: {} };
  for (const c of ['w', 'b']) for (const k of Object.keys(phSum[c])) ph[c][k] = Math.round(phSum[c][k] / phN[c][k] * 10) / 10;
  let op = null;
  parsed.moves.slice(0, 40).forEach(m => { const x = nameAt(m.after); if (x) op = x; });
  const r1 = v => (v == null ? null : Math.round(v * 10) / 10);
  return {
    id: game.id, v: CLASSIF_VERSION, sv: SUM_VERSION, t: Date.now(),
    meta: {
      w: { n: game.white.name, r: game.white.rating }, b: { n: game.black.name, r: game.black.rating },
      res: game.result, end: game.endTime, tc: game.tcKey || '', ctrl: game.timeControl || '', url: game.url || null, term: game.termination || '',
    },
    acc: { w: r1(R.accuracy.w), b: r1(R.accuracy.b) }, cc,
    elo: { w: cc ? eloFromAccuracy(cc.w, game.white.rating) : R.elo.w, b: cc ? eloFromAccuracy(cc.b, game.black.rating) : R.elo.b },
    counts: R.counts, ph, err, n, op,
  };
}

// Précision à afficher pour une couleur : celle de Chess.com si connue, sinon notre estimation.
export const accOfSum = (s, c) => (s?.cc ? s.cc[c] : s?.acc?.[c] ?? null);
// Nombre de coups brillants d'une couleur (anciens résumés : seulement ceux du joueur).
export const brillOfSum = (s, c) => (s?.counts ? s.counts[c]?.brilliant || 0 : s?.legacy?.b || 0);
