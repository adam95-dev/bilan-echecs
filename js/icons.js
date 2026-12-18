// Catégories de coups (façon « bilan de partie ») et leurs pastilles.

export const CLS = {
  brilliant:  { label: 'Brillant',      phrase: 'est un coup brillant', color: '#26c2a3', glyph: { t: '!!' } },
  great:      { label: 'Très bon coup', phrase: 'est un très bon coup', color: '#749bbf', glyph: { t: '!' } },
  best:       { label: 'Meilleur coup', phrase: 'est le meilleur coup', color: '#81b64c', glyph: { p: 'star' } },
  excellent:  { label: 'Excellent',     phrase: 'est excellent',        color: '#96bc4b', glyph: { p: 'thumb' } },
  good:       { label: 'Bon',           phrase: 'est un bon coup',      color: '#97af8b', glyph: { p: 'check' } },
  book:       { label: 'Théorique',     phrase: 'est un coup théorique', color: '#a88865', glyph: { p: 'book' } },
  forced:     { label: 'Forcé',         phrase: 'est forcé',            color: '#97af8b', glyph: { p: 'arrow' } },
  inaccuracy: { label: 'Imprécision',   phrase: 'est une imprécision',  color: '#f7c631', glyph: { t: '?!' } },
  mistake:    { label: 'Erreur',        phrase: 'est une erreur',       color: '#ffa459', glyph: { t: '?' } },
  miss:       { label: 'Coup manqué',   phrase: 'est un coup manqué',   color: '#ff7769', glyph: { p: 'x' } },
  blunder:    { label: 'Gaffe',         phrase: 'est une gaffe',        color: '#fa412d', glyph: { t: '??' } },
};

// ordre d'affichage dans le tableau du bilan
export const SUMMARY_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
// catégories qui reçoivent une pastille dans la liste des coups
export const NOTABLE = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);
export const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

const PATHS = {
  star: '<path fill="#fff" d="M10 3.6l1.95 4.1 4.45.55-3.3 3.05.85 4.45L10 13.55 6.05 15.75l.85-4.45-3.3-3.05 4.45-.55z"/>',
  thumb: '<path fill="#fff" d="M4.6 9.2h2.3v6.3H4.6zM8 15.5V9.3l2.6-4.6c.45-.75 1.75-.45 1.75.5v2.9h2.75c.85 0 1.45.8 1.25 1.6l-1.05 4.75c-.15.6-.7 1.05-1.3 1.05z"/>',
  check: '<path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M5.6 10.4l3 3 5.8-6.6"/>',
  book: '<path fill="#fff" d="M4.3 6.2c2.1-.85 3.9-.6 5.3.55v8.1c-1.45-1.05-3.25-1.3-5.3-.6zM15.7 6.2c-2.1-.85-3.9-.6-5.3.55v8.1c1.45-1.05 3.25-1.3 5.3-.6z"/>',
  x: '<path fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" d="M6.6 6.6l6.8 6.8M13.4 6.6l-6.8 6.8"/>',
  arrow: '<path fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" d="M5 10h9M10.5 6l4 4-4 4"/>',
};

export function clsIcon(cls, size = 20, extra = '') {
  const c = CLS[cls];
  if (!c) return '';
  let g;
  if (c.glyph.p) g = PATHS[c.glyph.p];
  else {
    const t = c.glyph.t;
    const fs = t.length > 1 ? 10.5 : 12.5;
    g = `<text x="10" y="${t.length > 1 ? 14 : 14.6}" text-anchor="middle" font-size="${fs}" font-weight="900" letter-spacing="${t.length > 1 ? -0.6 : 0}" font-family="Arial,Helvetica,sans-serif" fill="#fff">${t}</text>`;
  }
  return `<svg class="cls-ico ${extra}" width="${size}" height="${size}" viewBox="0 0 20 20" aria-label="${c.label}" role="img"><circle cx="10" cy="10.9" r="9.3" fill="rgba(0,0,0,.28)"/><circle cx="10" cy="10" r="9.3" fill="${c.color}"/>${g}</svg>`;
}

// Avatar du coach : un cavalier dans un médaillon.
export const COACH_SVG = `<svg viewBox="0 0 48 48" class="coach-svg" aria-hidden="true"><defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fca5c"/><stop offset="1" stop-color="#5d9a2f"/></linearGradient></defs><circle cx="24" cy="24" r="23" fill="url(#cg)"/><g transform="translate(8.5 7) scale(.7)" fill="none" fill-rule="evenodd" stroke="#1f1e1b" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"><path fill="#fff" d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path fill="#fff" d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><path fill="#1f1e1b" d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0m5.433-9.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5"/></g></svg>`;
