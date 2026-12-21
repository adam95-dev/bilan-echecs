// Échiquier : affichage, animation, flèches, pastilles et coups à la souris / au doigt.
import { Chess } from './chess.js';
import { clsIcon, CLS } from './icons.js';

const FILES = 'abcdefgh';

export class Board {
  constructor(el, { onMove } = {}) {
    this.el = el;
    this.onMove = onMove;
    this.orientation = 'w';
    this.fen = null;
    this.interactive = null; // couleur jouable ou null
    this.sel = null;
    this.opts = {};
    el.classList.add('board');
    el.innerHTML = '<div class="sqs"></div><div class="pcs"></div><svg class="arrows" viewBox="0 0 8 8" preserveAspectRatio="none"></svg><div class="badges"></div><div class="promo" hidden></div>';
    this.sqs = el.querySelector('.sqs');
    this.pcs = el.querySelector('.pcs');
    this.svg = el.querySelector('.arrows');
    this.badges = el.querySelector('.badges');
    this.promo = el.querySelector('.promo');
    this._buildSquares();
    this._bindPointer();
  }

  xy(sq) {
    const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
    return this.orientation === 'w' ? { x: f, y: 7 - r } : { x: 7 - f, y: r };
  }
  sqAt(x, y) {
    return this.orientation === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
  }

  _buildSquares() {
    let h = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const sq = this.sqAt(x, y);
        const light = (sq.charCodeAt(0) - 97 + +sq[1]) % 2 === 0; // a1 foncée, h1 claire
        let coord = '';
        if (x === 0) coord += `<span class="co rk">${sq[1]}</span>`;
        if (y === 7) coord += `<span class="co fl">${sq[0]}</span>`;
        h += `<div class="sq ${light ? 'l' : 'd'}" data-sq="${sq}">${coord}</div>`;
      }
    }
    this.sqs.innerHTML = h;
  }

  setOrientation(c) {
    if (c === this.orientation) return;
    this.orientation = c;
    this._buildSquares();
    if (this.fen) this.set(this.fen, { ...this.opts, animate: null });
  }
  flip() { this.setOrientation(this.orientation === 'w' ? 'b' : 'w'); }

  setInteractive(color) { this.interactive = color; this._clearSel(); }

  // opts : { lastMove:{from,to}, cls, animate:[{from,to}], arrows:[{from,to,color}], check }
  set(fen, opts = {}) {
    this.fen = fen;
    this.opts = opts;
    this._clearSel();
    this.promo.hidden = true;
    // pièces
    const place = fen.split(' ')[0].split('/');
    const pieces = [];
    place.forEach((row, ri) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) { f += +ch; continue; }
        const color = ch === ch.toUpperCase() ? 'w' : 'b';
        pieces.push({ sq: FILES[f] + (8 - ri), code: color + ch.toUpperCase() });
        f++;
      }
    });
    this.pcs.innerHTML = pieces.map(p => {
      const { x, y } = this.xy(p.sq);
      return `<div class="pc ${p.code}" data-sq="${p.sq}" style="transform:translate(${x * 100}%,${y * 100}%)"></div>`;
    }).join('');
    // animation
    if (opts.animate?.length) {
      const els = [];
      for (const a of opts.animate) {
        const el = this.pcs.querySelector(`.pc[data-sq="${a.to}"]`);
        if (!el) continue;
        const s = this.xy(a.from);
        el.style.transform = `translate(${s.x * 100}%,${s.y * 100}%)`;
        els.push([el, a.to]);
      }
      if (els.length) {
        void this.pcs.offsetWidth;
        for (const [el, to] of els) {
          const t = this.xy(to);
          el.classList.add('anim');
          el.style.transform = `translate(${t.x * 100}%,${t.y * 100}%)`;
        }
      }
    }
    // surlignage
    this.sqs.querySelectorAll('.hl,.chk').forEach(e => { e.classList.remove('hl', 'chk'); e.style.removeProperty('--hl'); });
    const hlColor = opts.cls ? hexA(CLS[opts.cls].color, 0.5) : null;
    if (opts.lastMove) {
      for (const s of [opts.lastMove.from, opts.lastMove.to]) {
        const e = this.sqs.querySelector(`[data-sq="${s}"]`);
        e.classList.add('hl');
        if (hlColor) e.style.setProperty('--hl', hlColor);
      }
    }
    if (opts.check) this.sqs.querySelector(`[data-sq="${opts.check}"]`)?.classList.add('chk');
    // pastille
    this.badges.innerHTML = '';
    if (opts.cls && opts.lastMove) {
      const { x, y } = this.xy(opts.lastMove.to);
      const b = document.createElement('div');
      b.className = 'badge' + (opts.animate?.length ? ' pop' : '') + (x === 7 ? ' edge-r' : '') + (y === 0 ? ' edge-t' : '');
      b.style.left = `${(x + 1) * 12.5}%`;
      b.style.top = `${y * 12.5}%`;
      b.innerHTML = clsIcon(opts.cls, 30);
      this.badges.appendChild(b);
    }
    this.drawArrows(opts.arrows || []);
  }

  drawArrows(arrows) {
    this.svg.innerHTML = arrows.map(a => arrowSvg(this.xy(a.from), this.xy(a.to), a.color || 'rgba(150,190,70,.85)')).join('');
  }

  // ---- interaction ---------------------------------------------------------
  _clearSel() {
    this.sel = null;
    this.sqs.querySelectorAll('.sel,.dot,.cap').forEach(e => e.classList.remove('sel', 'dot', 'cap'));
  }
  _select(sq) {
    this._clearSel();
    const ch = new Chess(this.fen);
    const p = ch.get(sq);
    if (!p || p.color !== this.interactive || ch.turn() !== this.interactive) return false;
    this.sel = { sq, moves: ch.moves({ square: sq, verbose: true }) };
    this.sqs.querySelector(`[data-sq="${sq}"]`).classList.add('sel');
    for (const m of this.sel.moves) this.sqs.querySelector(`[data-sq="${m.to}"]`).classList.add(m.captured ? 'cap' : 'dot');
    return true;
  }
  _squareFromEvent(e) {
    const r = this.el.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * 8);
    const y = Math.floor(((e.clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return this.sqAt(x, y);
  }
  async _tryMove(from, to) {
    const mv = this.sel?.moves.filter(m => m.to === to);
    if (!mv?.length) return false;
    let promotion;
    if (mv[0].promotion) promotion = await this._askPromotion(to, mv[0].color);
    if (mv[0].promotion && !promotion) { this._clearSel(); return true; }
    this._clearSel();
    this.onMove?.({ from, to, promotion });
    return true;
  }
  _askPromotion(to, color) {
    return new Promise(res => {
      const { x, y } = this.xy(to);
      const down = y === 0;
      this.promo.innerHTML = ['q', 'n', 'r', 'b'].map((p, k) =>
        `<button class="pc ${color}${p.toUpperCase()}" data-p="${p}" style="left:${x * 12.5}%;top:${(down ? y + k : y - k) * 12.5}%" aria-label="Promotion"></button>`).join('');
      this.promo.hidden = false;
      const done = e => {
        const b = e.target.closest('button');
        this.promo.hidden = true;
        this.promo.removeEventListener('click', done);
        res(b ? b.dataset.p : null);
      };
      this.promo.addEventListener('click', done);
    });
  }
  _bindPointer() {
    let drag = null, tapTo = null;
    this.el.addEventListener('pointerdown', e => {
      if (!this.interactive || e.button > 0 || !this.promo.hidden) return;
      const sq = this._squareFromEvent(e);
      if (!sq) return;
      if (this.sel && this.sel.sq !== sq && this.sel.moves.some(m => m.to === sq)) {
        // au doigt, on joue au relâcher : un glissé pour faire défiler la page ne joue rien
        if (e.pointerType === 'touch') { tapTo = { from: this.sel.sq, to: sq, x0: e.clientX, y0: e.clientY }; return; }
        this._tryMove(this.sel.sq, sq);
        return;
      }
      const already = this.sel?.sq === sq;
      if (!this._select(sq)) { this._clearSel(); return; }
      const pe = this.pcs.querySelector(`.pc[data-sq="${sq}"]`);
      drag = { sq, pe, x0: e.clientX, y0: e.clientY, moving: false, fresh: !already };
      this.el.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    this.el.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moving && Math.hypot(dx, dy) < 5) return;
      drag.moving = true;
      const r = this.el.getBoundingClientRect();
      const s = r.width / 8;
      const px = e.clientX - r.left - s / 2, py = e.clientY - r.top - s / 2;
      drag.pe.classList.add('drag');
      drag.pe.style.transform = `translate(${px}px,${py}px)`;
    });
    const end = e => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!d.moving) return;
      const to = this._squareFromEvent(e);
      d.pe.classList.remove('drag');
      const { x, y } = this.xy(d.sq);
      if (!to || to === d.sq || !this.sel?.moves.some(m => m.to === to)) {
        d.pe.style.transform = `translate(${x * 100}%,${y * 100}%)`;
        if (to !== d.sq) this._clearSel();
        return;
      }
      const t = this.xy(to);
      d.pe.style.transform = `translate(${t.x * 100}%,${t.y * 100}%)`;
      this._tryMove(d.sq, to);
    };
    this.el.addEventListener('pointerup', e => {
      if (tapTo) {
        const t = tapTo;
        tapTo = null;
        if (Math.hypot(e.clientX - t.x0, e.clientY - t.y0) < 12 && this.sel?.sq === t.from) this._tryMove(t.from, t.to);
        return;
      }
      end(e);
    });
    // le navigateur a pris la main (défilement de la page au doigt) : on annule
    this.el.addEventListener('pointercancel', () => {
      tapTo = null;
      if (!drag) return;
      const d = drag;
      drag = null;
      d.pe?.classList.remove('drag');
      const { x, y } = this.xy(d.sq);
      if (d.pe) d.pe.style.transform = `translate(${x * 100}%,${y * 100}%)`;
      if (d.fresh) this._clearSel();
    });
  }
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function arrowSvg(a, b, color) {
  const ax = a.x + 0.5, ay = a.y + 0.5, bx = b.x + 0.5, by = b.y + 0.5;
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  const knight = (dx === 1 && dy === 2) || (dx === 2 && dy === 1);
  const w = 0.18, head = 0.42, hw = 0.4;
  if (knight) {
    // flèche en L : d'abord la grande branche
    const cx = dx === 2 ? bx : ax, cy = dx === 2 ? ay : by;
    const seg2 = head2(cx, cy, bx, by, head, hw);
    return `<g opacity=".9"><path d="M${ax} ${ay} L${cx} ${cy} L${seg2.bx} ${seg2.by}" stroke="${color}" stroke-width="${w}" fill="none" stroke-linejoin="round" stroke-linecap="butt" transform="translate(0 0)"/>${seg2.poly(color)}</g>`;
  }
  const s = head2(ax, ay, bx, by, head, hw);
  const len = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  const sx = ax + ux * 0.25, sy = ay + uy * 0.25;
  return `<g opacity=".9"><line x1="${sx}" y1="${sy}" x2="${s.bx}" y2="${s.by}" stroke="${color}" stroke-width="${w}"/>${s.poly(color)}</g>`;
}
function head2(ax, ay, bx, by, head, hw) {
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  const tipx = bx - ux * 0.08, tipy = by - uy * 0.08;
  const baseX = tipx - ux * head, baseY = tipy - uy * head;
  const px = -uy * hw / 2, py = ux * hw / 2;
  return {
    bx: baseX, by: baseY,
    poly: c => `<polygon points="${tipx},${tipy} ${baseX + px},${baseY + py} ${baseX - px},${baseY - py}" fill="${c}"/>`,
  };
}
