// Petites fonctions utilitaires partagées.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---- Notation française -------------------------------------------------
const FR_LETTER = { K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' };
export function sanFr(san) {
  if (!san) return '';
  return san.replace(/^([KQRBN])/, m => FR_LETTER[m]).replace(/=([QRBN])/, (_, p) => '=' + FR_LETTER[p]);
}

// noms des pièces (type chess.js : p n b r q k)
export const PIECE = {
  p: { nom: 'pion', le: 'le pion', un: 'un pion', votre: 'votre pion', val: 1 },
  n: { nom: 'cavalier', le: 'le cavalier', un: 'un cavalier', votre: 'votre cavalier', val: 3 },
  b: { nom: 'fou', le: 'le fou', un: 'un fou', votre: 'votre fou', val: 3 },
  r: { nom: 'tour', le: 'la tour', un: 'une tour', votre: 'votre tour', val: 5 },
  q: { nom: 'dame', le: 'la dame', un: 'une dame', votre: 'votre dame', val: 9 },
  k: { nom: 'roi', le: 'le roi', un: 'un roi', votre: 'votre roi', val: 100 },
};

export const colorName = c => (c === 'w' ? 'Blancs' : 'Noirs');
export const other = c => (c === 'w' ? 'b' : 'w');

// ---- Évaluations ----------------------------------------------------------
// Une évaluation est toujours exprimée du point de vue des Blancs :
//   { cp: 35 } ou { mate: 3 } (mat en 3 pour les Blancs) ou { mate: -2 }
//   { term: '1-0' | '0-1' | '1/2' } pour une position finale.
export function winPct(ev, k = 0.00368208) {
  if (!ev) return 50;
  if (ev.term) return ev.term === '1-0' ? 100 : ev.term === '0-1' ? 0 : 50;
  if (ev.mate != null) return ev.mate > 0 ? 100 : ev.mate < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, ev.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-k * cp)) - 1);
}
export const winFor = (ev, color, k) => (color === 'w' ? winPct(ev, k) : 100 - winPct(ev, k));

// centipions bornés (pour la perte moyenne)
export function cpOf(ev) {
  if (!ev) return 0;
  if (ev.term) return ev.term === '1-0' ? 1000 : ev.term === '0-1' ? -1000 : 0;
  if (ev.mate != null) return ev.mate > 0 ? 1000 : -1000;
  return Math.max(-1000, Math.min(1000, ev.cp ?? 0));
}

export function evalText(ev, { sign = true } = {}) {
  if (!ev) return '';
  if (ev.term) return ev.term === '1/2' ? '½-½' : ev.term;
  if (ev.mate != null) return (ev.mate > 0 ? (sign ? '+' : '') : '-') + 'M' + Math.abs(ev.mate);
  const v = (ev.cp ?? 0) / 100;
  const s = Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(2);
  return (v > 0 ? (sign ? '+' : '') : v < 0 ? '-' : '') + s;
}
// format court pour la barre d'évaluation
export function evalShort(ev) {
  if (!ev) return '0.0';
  if (ev.term) return ev.term === '1/2' ? '½' : ev.term;
  if (ev.mate != null) return 'M' + Math.abs(ev.mate);
  const v = Math.abs((ev.cp ?? 0) / 100);
  return v >= 10 ? v.toFixed(0) : v.toFixed(1);
}

// ---- Dates ---------------------------------------------------------------
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_LONG = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
export const monthLabel = (y, m) => `${MOIS_LONG[m - 1]} ${y}`;
export function dateLabel(ms) {
  const d = new Date(ms);
  return `${d.getDate()} ${MOIS[d.getMonth()]}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function toast(msg, ms = 3200) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

export function sqToIdx(sq) { return { f: sq.charCodeAt(0) - 97, r: +sq[1] - 1 }; }
