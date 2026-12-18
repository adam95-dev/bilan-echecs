// Graphique d'évaluation (avantage blanc en clair, noir en sombre), cliquable.
import { winPct } from './util.js';
import { CLS } from './icons.js';

const DOT = new Set(['brilliant', 'great', 'mistake', 'miss', 'blunder']);

export class EvalGraph {
  constructor(el, { onSeek } = {}) {
    this.el = el;
    this.onSeek = onSeek;
    this.data = { evs: [], cls: [], total: 0 };
    this.cur = 0;
    el.classList.add('graph');
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(el);
    let down = false;
    const seek = e => {
      const r = el.getBoundingClientRect();
      const n = Math.max(1, this.data.total - 1);
      const i = Math.round(((e.clientX - r.left) / r.width) * n);
      const max = this.data.evs.filter(Boolean).length - 1;
      this.onSeek?.(Math.max(0, Math.min(Math.min(n, max), i)));
    };
    el.addEventListener('pointerdown', e => { down = true; el.setPointerCapture(e.pointerId); seek(e); });
    el.addEventListener('pointermove', e => { if (down) seek(e); });
    el.addEventListener('pointerup', () => { down = false; });
  }
  // evs : évaluations par position (peut contenir des null pendant l'analyse)
  setData(evs, cls, total) { this.data = { evs, cls: cls || [], total: total || evs.length }; this.draw(); }
  setCursor(i) { this.cur = i; this.draw(); }
  draw() {
    const W = this.el.clientWidth, H = this.el.clientHeight;
    if (!W || !H) return;
    const { evs, cls, total } = this.data;
    const n = Math.max(2, total);
    const X = i => (i / (n - 1)) * W;
    const Y = ev => H - (winPct(ev) / 100) * H;
    let pts = [];
    for (let i = 0; i < evs.length; i++) { if (!evs[i]) break; pts.push([X(i), Y(evs[i])]); }
    let area = '';
    if (pts.length) {
      area = `M0 ${H} ` + pts.map(([x, y]) => `L${x.toFixed(1)} ${y.toFixed(1)}`).join(' ') + ` L${pts[pts.length - 1][0].toFixed(1)} ${H} Z`;
    }
    const dots = [];
    cls.forEach((c, k) => {
      const i = k + 1;
      if (!c || !DOT.has(c) || !evs[i]) return;
      dots.push(`<circle cx="${X(i).toFixed(1)}" cy="${Y(evs[i]).toFixed(1)}" r="3.6" fill="${CLS[c].color}" stroke="#262522" stroke-width="1"/>`);
    });
    const cx = X(this.cur);
    this.el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="Graphique d'évaluation">
      <rect width="${W}" height="${H}" fill="#403d39"/>
      ${area ? `<path d="${area}" fill="#ffffff"/>` : ''}
      <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#8b8987" stroke-opacity=".55" stroke-width="1"/>
      <line x1="${cx}" y1="0" x2="${cx}" y2="${H}" stroke="#81b64c" stroke-width="2"/>
      ${dots.join('')}
    </svg>`;
  }
}
