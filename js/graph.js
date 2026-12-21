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
    // À la souris, on choisit le coup tout de suite. Au doigt, seulement sur un appui court ou un
    // glissé horizontal : un glissé vertical fait défiler la page sans changer de coup. Le suivi passe
    // par window : le panneau se redessine à chaque coup et le graphique peut changer de place.
    let down = null;
    const seek = e => {
      const r = el.getBoundingClientRect();
      const n = Math.max(1, this.data.total - 1);
      const i = Math.round(((e.clientX - r.left) / r.width) * n);
      const max = this.data.evs.filter(Boolean).length - 1;
      this.onSeek?.(Math.max(0, Math.min(Math.min(n, max), i)));
    };
    const onMove = e => {
      if (!down || e.pointerId !== down.id) return;
      if (!down.scrub) {
        const dx = Math.abs(e.clientX - down.x), dy = Math.abs(e.clientY - down.y);
        if (dx < 10 || dx < dy * 1.5) return;
        down.scrub = true;
      }
      seek(e);
    };
    const onUp = e => {
      if (down && e.pointerId === down.id && !down.scrub && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10) seek(e);
      stop();
    };
    const stop = () => {
      down = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', stop);
    };
    el.addEventListener('pointerdown', e => {
      stop();
      const touch = e.pointerType === 'touch';
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, scrub: !touch };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', stop);
      if (!touch) { e.preventDefault(); seek(e); }
    });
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
