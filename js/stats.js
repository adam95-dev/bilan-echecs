// Écran « Stats » : progression, coups, phases, erreurs typiques, ouvertures, résultats par contexte,
// forme du moment ; pour un autre joueur : préparation de match et comparaison avec moi.
import { esc, monthLabel } from './util.js';
import { CLS, SUMMARY_ORDER, clsIcon } from './icons.js';
import { mem } from './db.js';
import { accOfSum } from './summary.js';
import { trOpening, loadOpenings, knownOpening } from './openings.js';
import { myAccounts } from './players.js';

const F = { period: '1y', tc: 'all', account: null };
const PERIODS = [['30d', '30 jours', 30], ['3m', '3 mois', 91], ['1y', '1 an', 365], ['all', 'Tout', null]];
const TCS = [['all', 'Toutes'], ['rapid', 'Rapide'], ['blitz', 'Blitz'], ['bullet', 'Bullet'], ['daily', 'Quotidienne']];
const TC_LABEL = Object.fromEntries(TCS);
const PHASES = [['opening', 'Ouverture'], ['middlegame', 'Milieu de jeu'], ['endgame', 'Finale']];
// couleurs des séries (palette validée pour fond sombre) : 1 bleu, 2 orange, 3 turquoise
const SERIES = ['#338ced', '#e76624', '#00a888'];
const RES_COL = { V: '#81b64c', N: '#8b8987', D: '#d64f3e' };

const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const fmt1 = v => (v == null ? '–' : v.toFixed(1).replace('.', ','));
const fmt2 = v => (v == null ? '–' : v.toFixed(2).replace('.', ','));
const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const resOf = (res, c) => (res === '1/2-1/2' ? 'N' : (res === '1-0') === (c === 'w') ? 'V' : 'D');
const family = name => (name ? trOpening(name.split(':')[0]) : null);

// ---- Données : une ligne par partie du joueur (analysée ou non) ----
function sumRows(accounts) {
  const set = new Set(accounts);
  const out = new Map();
  for (const s of mem.sums.values()) {
    if (!s.counts || !s.meta) continue;
    const c = set.has((s.meta.w.n || '').toLowerCase()) ? 'w' : set.has((s.meta.b.n || '').toLowerCase()) ? 'b' : null;
    if (!c) continue;
    const o = c === 'w' ? 'b' : 'w';
    out.set(s.id, {
      id: s.id, t: s.meta.end, c, res: resOf(s.meta.res, c), tc: s.meta.tc, account: s.meta[c].n.toLowerCase(),
      myR: s.meta[c].r, oppR: s.meta[o].r, opp: s.meta[o].n, term: s.meta.term,
      acc: accOfSum(s, c), elo: s.elo?.[c] ?? null, counts: s.counts[c] || {}, ph: s.ph?.[c] || {}, err: s.err?.[c] || {},
      fam: family(s.op), a: true,
    });
  }
  return out;
}
function rowsFor(accounts, allGames) {
  const sums = sumRows(accounts);
  if (!allGames) return [...sums.values()];
  return allGames.map(g => sums.get(g.id) || {
    id: g.id, t: g.endTime, c: g.userColor, res: resOf(g.result, g.userColor), tc: g.tcKey, account: g.account,
    myR: (g.userColor === 'w' ? g.white : g.black).rating, oppR: (g.userColor === 'w' ? g.black : g.white).rating,
    opp: (g.userColor === 'w' ? g.black : g.white).name, term: g.termination, fam: family(knownOpening(g.id)), a: false,
  }).filter(r => r.c);
}
function filterRows(rows, { usePeriod = true } = {}) {
  const days = PERIODS.find(p => p[0] === F.period)?.[2];
  const from = usePeriod && days ? Date.now() - days * 86400000 : 0;
  return rows.filter(r => r.t >= from && (F.tc === 'all' || r.tc === F.tc) && (!F.account || r.account === F.account));
}

// ---- Agrégats ----
function aggregate(rows) {
  const A = rows.filter(r => r.a);
  const per = k => (A.length ? A.reduce((s, r) => s + (r.counts[k] || 0), 0) / A.length : null);
  const ph = {};
  for (const [k] of PHASES) ph[k] = avg(A.map(r => r.ph[k]).filter(v => v != null));
  const err = {};
  for (const k of ['opening', 'middlegame', 'endgame', 'hanging', 'missedWin', 'mateMissed', 'mateAllowed', 'time']) err[k] = A.length ? A.reduce((s, r) => s + (r.err[k] || 0), 0) / A.length : null;
  const res = { V: 0, N: 0, D: 0 };
  rows.forEach(r => { res[r.res]++; });
  return {
    n: rows.length, nA: A.length, A, rows,
    acc: avg(A.map(r => r.acc).filter(v => v != null)),
    elo: avg(A.map(r => r.elo).filter(v => v != null)),
    res, score: rows.length ? (res.V + res.N / 2) / rows.length : null,
    per, ph, err,
    bad: A.length ? A.reduce((s, r) => s + (r.counts.mistake || 0) + (r.counts.blunder || 0) + (r.counts.miss || 0), 0) / A.length : null,
  };
}

// ---- Petits composants ----
function chips(name, list, cur) {
  return `<div class="schips" role="group">${list.map(([k, l]) => `<button type="button" class="fchip${cur === k ? ' on' : ''}" data-${name}="${esc(k ?? '')}" aria-pressed="${cur === k}">${esc(l)}</button>`).join('')}</div>`;
}
function resBar(res, n) {
  if (!n) return '<span class="muted small">–</span>';
  return `<span class="rbar" role="img" aria-label="${res.V} victoires, ${res.N} nulles, ${res.D} défaites">${['V', 'N', 'D'].map(k => (res[k] ? `<i style="flex:${res[k]};background:${RES_COL[k]}" title="${k === 'V' ? 'Victoires' : k === 'N' ? 'Nulles' : 'Défaites'} : ${res[k]} (${pct(res[k], n)} %)">${pct(res[k], n) >= 18 ? pct(res[k], n) + ' %' : ''}</i>` : '')).join('')}</span>`;
}
const resLegend = `<p class="rlegend">${[['V', 'Victoires'], ['N', 'Nulles'], ['D', 'Défaites']].map(([k, l]) => `<span><i style="background:${RES_COL[k]}"></i>${l}</span>`).join('')}</p>`;
// Plus haut classement atteint (record Chess.com), pour la cadence choisie ou la meilleure
function recordTile(accounts, rows) {
  const tcs = F.tc === 'all' ? ['rapid', 'blitz', 'bullet', 'daily'] : [F.tc];
  let best = null;
  for (const u of F.account ? [F.account] : accounts) {
    const b = mem.players.get(u)?.best || {};
    for (const k of tcs) if (b[k] && (!best || b[k].r > best.r)) best = { ...b[k], k };
  }
  if (!best) { // pas encore de records Chess.com : d'après les parties chargées
    for (const r of rows) if (r.myR && tcs.includes(r.tc) && (!F.account || r.account === F.account) && (!best || r.myR > best.r)) best = { r: r.myR, t: r.t / 1000, k: r.tc };
  }
  if (!best) return tile('–', 'Record', 'plus haut Elo');
  const d = new Date(best.t * 1000);
  const when = best.t ? monthLabel(d.getFullYear(), d.getMonth() + 1) : '';
  return tile(String(best.r), 'Record', [TC_LABEL[best.k], when].filter(Boolean).join(' · '));
}
function tile(v, label, sub = '') {
  return `<div class="tile"><b>${esc(v)}</b><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
}
function meter(v) {
  return `<span class="meter"><i style="width:${Math.max(0, Math.min(100, v || 0))}%"></i></span>`;
}

// ---- Graphique en ligne (un seul axe), avec réticule et infobulle ----
const charts = new Map();
let chartSeq = 0;
function bucketize(rows, valueOf, span) {
  const byMonth = span > 140 * 86400000;
  const key = t => { const d = new Date(t); if (byMonth) return `${d.getFullYear()}-${d.getMonth()}`; const m = new Date(d); m.setHours(0, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m.toISOString().slice(0, 10); };
  const label = t => { const d = new Date(t); return byMonth ? monthLabel(d.getFullYear(), d.getMonth() + 1) : `sem. du ${d.getDate()}/${d.getMonth() + 1}`; };
  const B = new Map();
  for (const r of rows) {
    const v = valueOf(r);
    if (v == null) continue;
    const k = key(r.t);
    if (!B.has(k)) B.set(k, { t: r.t, vals: [], label: label(r.t) });
    const b = B.get(k);
    b.vals.push(v); b.t = Math.min(b.t, r.t); b.last = r;
  }
  return [...B.values()].sort((a, b) => a.t - b.t);
}
function lineChart({ series, unit = '', decimals = 1, width, table: withTable = true }) {
  const all = series.flatMap(s => s.pts);
  if (all.length < 2) return '';
  const W = Math.max(260, width), H = 170, L = 36, R = 48, T = 14, Bm = 24;
  const xs = [...new Set(all.map(p => p.x))].sort((a, b) => a - b);
  const x0 = xs[0], x1 = xs[xs.length - 1] === x0 ? x0 + 1 : xs[xs.length - 1];
  let y0 = Math.min(...all.map(p => p.y)), y1 = Math.max(...all.map(p => p.y));
  const padY = Math.max((y1 - y0) * 0.15, decimals ? 2 : 20);
  y0 -= padY; y1 += padY;
  const X = x => L + (x - x0) / (x1 - x0) * (W - L - R);
  const Y = y => T + (1 - (y - y0) / (y1 - y0)) * (H - T - Bm);
  const fmtV = v => (decimals ? v.toFixed(decimals).replace('.', ',') : Math.round(v)) + unit;
  const ticks = [y0 + (y1 - y0) * 0.2, y0 + (y1 - y0) * 0.5, y0 + (y1 - y0) * 0.8];
  let h = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map(s => s.name).join(', '))}">`;
  for (const t of ticks) h += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" class="grid"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end" class="axis">${decimals ? Math.round(t) : Math.round(t / 10) * 10}</text>`;
  const xl = [all.reduce((a, p) => (p.x < a.x ? p : a)), all.reduce((a, p) => (p.x > a.x ? p : a))];
  h += `<text x="${L}" y="${H - 6}" class="axis">${esc(xl[0].label)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end" class="axis">${esc(xl[1].label)}</text>`;
  series.forEach(s => {
    if (!s.pts.length) return;
    const d = s.pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    h += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const last = s.pts[s.pts.length - 1];
    h += `<circle cx="${X(last.x)}" cy="${Y(last.y)}" r="4" fill="${s.color}" stroke="#262421" stroke-width="2"/>`;
    h += `<text x="${X(last.x) + 8}" y="${Y(last.y) + 4}" class="end">${esc(fmtV(last.y))}</text>`;
  });
  h += `<line class="xhair" x1="0" x2="0" y1="${T}" y2="${H - Bm}" visibility="hidden"/></svg>`;
  const id = 'c' + (++chartSeq);
  charts.set(id, { series, X, xs, fmtV, W, L, R });
  const legend = series.length > 1 ? `<p class="clegend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</p>` : '';
  const table = !withTable ? '' : `<details class="ctable"><summary>Voir les valeurs</summary><table><tr><th>Période</th>${series.map(s => `<th>${esc(s.name)}</th>`).join('')}</tr>${
    xs.map(x => `<tr><td>${esc((all.find(p => p.x === x) || {}).label || '')}</td>${series.map(s => { const p = s.pts.find(q => q.x === x); return `<td>${p ? esc(fmtV(p.y)) : '–'}</td>`; }).join('')}</tr>`).join('')}</table></details>`;
  return `${legend}<div class="chart" data-chart="${id}" tabindex="0">${h}<div class="tip" hidden></div></div>${table}`;
}
function attachCharts(root) {
  for (const el of root.querySelectorAll('.chart')) {
    const c = charts.get(el.dataset.chart);
    if (!c) continue;
    const tip = el.querySelector('.tip'), hair = el.querySelector('.xhair');
    const show = x => {
      const near = c.xs.reduce((a, v) => (Math.abs(c.X(v) - x) < Math.abs(c.X(a) - x) ? v : a), c.xs[0]);
      const px = c.X(near);
      hair.setAttribute('x1', px); hair.setAttribute('x2', px); hair.setAttribute('visibility', 'visible');
      tip.replaceChildren();
      const pts = c.series.map(s => [s, s.pts.find(p => p.x === near)]).filter(([, p]) => p);
      const head = document.createElement('div'); head.className = 'tip-h'; head.textContent = pts[0]?.[1].label || ''; tip.append(head);
      for (const [s, p] of pts) {
        const row = document.createElement('div');
        const key = document.createElement('i'); key.style.background = s.color;
        const v = document.createElement('b'); v.textContent = c.fmtV(p.y);
        const n = document.createElement('span'); n.textContent = ` ${s.name}${p.n ? ` · ${p.n} p.` : ''}`;
        row.append(key, v, n); tip.append(row);
      }
      tip.hidden = false;
      const left = Math.min(Math.max(px - tip.offsetWidth / 2, 0), c.W - tip.offsetWidth);
      tip.style.left = left + 'px';
    };
    const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); };
    el.addEventListener('pointermove', e => show(e.clientX - el.getBoundingClientRect().left));
    el.addEventListener('pointerleave', hide);
    el.addEventListener('focus', () => show(c.X(c.xs[c.xs.length - 1])));
    el.addEventListener('blur', hide);
  }
}

// ---- Sections ----
function progressSection(S, width) {
  const rows = S.rows;
  if (rows.length < 2) return '';
  const span = rows[rows.length - 1].t - rows[0].t;
  const accB = bucketize(S.A, r => r.acc, span);
  const accChart = accB.length >= 2 ? lineChart({ width, series: [{ name: 'Précision', color: '#81b64c', pts: accB.map(b => ({ x: b.t, y: avg(b.vals), label: b.label, n: b.vals.length })) }] }) : '';
  const tcs = ['rapid', 'blitz', 'bullet', 'daily'].filter(k => (F.tc === 'all' || F.tc === k) && rows.some(r => r.tc === k && r.myR));
  const rSeries = tcs.slice(0, 3).map((k, i) => {
    const B = bucketize(rows.filter(r => r.tc === k), r => r.myR, span);
    return { name: TC_LABEL[k], color: SERIES[i], pts: B.map(b => ({ x: b.t, y: b.last.myR, label: b.label, n: b.vals.length })) };
  }).filter(s => s.pts.length);
  const rChart = rSeries.some(s => s.pts.length >= 2) ? lineChart({ width, series: rSeries, decimals: 0, table: false }) : '';
  if (!accChart && !rChart) return '';
  return `<h3 class="ssec">Progression</h3><div class="scard">
    ${accChart ? `<h4>Précision ${span > 140 * 86400000 ? 'mois par mois' : 'semaine par semaine'}</h4>${accChart}` : '<p class="muted small">La courbe de précision apparaît avec des parties analysées sur plusieurs semaines.</p>'}
    ${rChart ? `<h4>Classement Chess.com</h4>${rChart}` : ''}
  </div>`;
}

function movesSection(S, who) {
  if (!S.nA) return '';
  return `<h3 class="ssec">${who === 'me' ? 'Tes coups' : 'Ses coups'} <small>(moyenne par partie)</small></h3><div class="scard"><table class="mtable">${
    SUMMARY_ORDER.map(k => `<tr><td>${clsIcon(k, 20)}</td><th>${esc(CLS[k].label)}</th><td class="v">${fmt2(S.per(k))}</td></tr>`).join('')}</table></div>`;
}

function phasesSection(S, who) {
  if (!S.nA) return '';
  const worst = PHASES.filter(([k]) => S.ph[k] != null).sort((a, b) => S.ph[a[0]] - S.ph[b[0]])[0];
  return `<h3 class="ssec">Où ${who === 'me' ? 'tu perds' : 'il perd'} des points</h3><div class="scard">
    <table class="ptable">${PHASES.map(([k, l]) => `<tr><th>${l}</th><td>${meter(S.ph[k])}</td><td class="v">${fmt1(S.ph[k])}</td><td class="e">${S.err[k] != null ? `${fmt1(S.err[k])} err./p.` : ''}</td></tr>`).join('')}</table>
    <p class="muted small">Précision moyenne par phase, et nombre moyen d’erreurs, coups manqués et gaffes par partie.${worst ? ` Le point faible : <b>${esc(worst[1].toLowerCase())}</b>.` : ''}</p>
  </div>`;
}

const ERRS = [
  ['hanging', 'Pièces laissées en prise', 'Avant chaque coup, vérifie ce que ta pièce attaque… et ce qui reste sans défense.'],
  ['missedWin', 'Occasions manquées', 'Quand l’adversaire se trompe, cherche d’abord les échecs, les prises et les menaces.'],
  ['mateMissed', 'Mats ratés', 'Dès que le roi adverse est exposé, regarde tous les échecs possibles.'],
  ['mateAllowed', 'Mats subis', 'Garde un œil sur la sécurité de ton roi, surtout les cases de la dernière rangée.'],
  ['time', 'Erreurs sous la pression de la pendule', 'Joue plus vite les coups simples de l’ouverture pour garder du temps pour la fin.'],
];
function errorsSection(S, who) {
  if (!S.nA) return '';
  const list = ERRS.map(([k, l, tip]) => ({ k, l, tip, v: S.err[k] || 0 })).sort((a, b) => b.v - a.v);
  const top = list[0];
  return `<h3 class="ssec">Erreurs typiques</h3><div class="scard"><table class="mtable">${
    list.map(e => `<tr><th>${esc(e.l)}</th><td class="v">${fmt1(e.v * 10)}</td></tr>`).join('')}</table>
    <p class="muted small">Pour 10 parties analysées. Une erreur peut compter dans plusieurs lignes.</p>
    ${top.v > 0 && who === 'me' ? `<p class="hint">💡 ${esc(top.tip)}</p>` : ''}
  </div>`;
}

function openingsTable(rows, limit = 5) {
  const by = new Map();
  for (const r of rows) {
    if (!r.fam) continue;
    if (!by.has(r.fam)) by.set(r.fam, { name: r.fam, n: 0, res: { V: 0, N: 0, D: 0 }, acc: [] });
    const o = by.get(r.fam);
    o.n++; o.res[r.res]++;
    if (r.acc != null) o.acc.push(r.acc);
  }
  const list = [...by.values()].sort((a, b) => b.n - a.n);
  return { list, top: list.slice(0, limit) };
}
function openingsSection(S, who) {
  const blocks = ['w', 'b'].map(c => {
    const { top } = openingsTable(S.rows.filter(r => r.c === c));
    if (!top.length) return '';
    return `<h4>${c === 'w' ? 'Avec les Blancs' : 'Avec les Noirs'}</h4><table class="otable">${top.map(o =>
      `<tr><th>${esc(o.name)}<small>${plural(o.n, 'partie', 'parties')}${o.acc.length ? ` · précision ${fmt1(avg(o.acc))}${o.acc.length < o.n ? ` (sur ${o.acc.length} analysée${o.acc.length > 1 ? 's' : ''})` : ''}` : ''}</small></th><td>${resBar(o.res, o.n)}</td></tr>`).join('')}</table>`;
  }).join('');
  if (!blocks) return '';
  return `<h3 class="ssec">${who === 'me' ? 'Tes ouvertures' : 'Ses ouvertures'}</h3><div class="scard">${resLegend}${blocks}</div>`;
}

function contextSection(S) {
  if (!S.n) return '';
  const group = (keyOf, labels) => labels.map(([k, l]) => {
    const rs = S.rows.filter(r => keyOf(r) === k);
    if (!rs.length) return '';
    const res = { V: 0, N: 0, D: 0 }; rs.forEach(r => { res[r.res]++; });
    const accs = rs.map(r => r.acc).filter(v => v != null);
    const acc = avg(accs);
    return `<tr><th>${esc(l)}<small>${plural(rs.length, 'partie', 'parties')}${acc != null ? ` · précision ${fmt1(acc)}${accs.length < rs.length ? ` (sur ${accs.length} analysée${accs.length > 1 ? 's' : ''})` : ''}` : ''}</small></th><td>${resBar(res, rs.length)}</td></tr>`;
  }).join('');
  const tc = F.tc === 'all' ? group(r => r.tc, TCS.slice(1)) : '';
  const col = group(r => r.c, [['w', 'Avec les Blancs'], ['b', 'Avec les Noirs']]);
  const opp = group(r => (r.oppR == null || r.myR == null ? null : r.oppR > r.myR + 50 ? 'up' : r.oppR < r.myR - 50 ? 'down' : 'eq'),
    [['up', 'Contre plus fort (+50)'], ['eq', 'Contre niveau égal'], ['down', 'Contre plus faible (−50)']]);
  const losses = S.rows.filter(r => r.res === 'D');
  const onTime = losses.filter(r => /temps/.test(r.term || '')).length;
  return `<h3 class="ssec">Résultats par contexte</h3><div class="scard">${resLegend}
    ${tc ? `<h4>Par cadence</h4><table class="otable">${tc}</table>` : ''}
    <h4>Par couleur</h4><table class="otable">${col}</table>
    ${opp ? `<h4>Selon le classement de l’adversaire</h4><table class="otable">${opp}</table>` : ''}
    <h4>Pendule</h4><p class="small">${losses.length ? `${pct(onTime, losses.length)} % des défaites au temps (${onTime} sur ${losses.length}).` : 'Aucune défaite sur la période.'}
    ${S.nA ? ` ${fmt1((S.err.time || 0) * 10)} erreurs sous la pression de la pendule pour 10 parties.` : ''}</p>
  </div>`;
}

function formOf(rows) {
  const recent = [...rows].sort((a, b) => b.t - a.t);
  const last10 = recent.slice(0, 10);
  const since = Date.now() - 30 * 86400000;
  const trends = ['rapid', 'blitz', 'bullet'].map(k => {
    const rs = rows.filter(r => r.tc === k && r.myR).sort((a, b) => a.t - b.t);
    if (rs.length < 2) return null;
    const lastR = rs[rs.length - 1];
    const before = [...rs].reverse().find(r => r.t < since) || rs[0];
    return { k, now: lastR.myR, delta: lastR.myR - before.myR, n: rs.filter(r => r.t >= since).length };
  }).filter(x => x && x.n);
  const accRecent = avg(recent.filter(r => r.a && r.acc != null).slice(0, 10).map(r => r.acc));
  return { last10, trends, accRecent };
}
function formSection(rows, who, accAll) {
  const f = formOf(rows);
  if (!f.last10.length) return '';
  return `<h3 class="ssec">${who === 'me' ? 'Ta forme du moment' : 'Sa forme du moment'}</h3><div class="scard">
    <p class="last10" aria-label="10 derniers résultats, du plus récent au plus ancien">${f.last10.map(r => `<span class="res ${r.res}">${r.res}</span>`).join('')}<small>← plus récent</small></p>
    ${f.trends.length ? `<p class="small">${f.trends.map(t => `${TC_LABEL[t.k]} ${t.now} (<b class="${t.delta >= 0 ? 'up' : 'down'}">${t.delta >= 0 ? '+' : ''}${t.delta}</b> en 30 jours)`).join(' · ')}</p>` : ''}
    ${f.accRecent != null && accAll != null ? `<p class="small">Précision sur les 10 dernières parties analysées : <b>${fmt1(f.accRecent)}</b> (moyenne de la période : ${fmt1(accAll)}).</p>` : ''}
  </div>`;
}

// ---- Préparer un match contre un autre joueur ----
function prepSection(S, rowsAll, name) {
  const cards = [];
  // ses ouvertures
  const op = ['w', 'b'].map(c => {
    const { top } = openingsTable(rowsAll.filter(r => r.c === c), 3);
    if (!top.length) return '';
    return `<li><b>${c === 'w' ? 'Avec les Blancs' : 'Avec les Noirs'}</b> : ${top.map(o => `${esc(o.name)} <small>(${o.n} p., ${pct(o.res.V + o.res.N / 2, o.n)} % des points)</small>`).join(', ')}</li>`;
  }).join('');
  const weakOp = openingsTable(rowsAll.filter(r => r.a)).list.filter(o => o.acc.length >= 2).sort((a, b) => avg(a.acc) - avg(b.acc))[0];
  cards.push(`<div class="pcard2"><h4>Ses ouvertures</h4>${op ? `<ul>${op}</ul>` : '<p class="muted small">Pas encore de parties.</p>'}
    ${weakOp ? `<p class="small">Là où il se trompe le plus : <b>${esc(weakOp.name)}</b> (précision ${fmt1(avg(weakOp.acc))}).</p>` : ''}</div>`);
  // ses points faibles
  const weak = [];
  const ph = PHASES.filter(([k]) => S.ph[k] != null).sort((a, b) => S.ph[a[0]] - S.ph[b[0]]);
  if (ph.length >= 2) weak.push(`Phase la plus faible : <b>${esc(ph[0][1].toLowerCase())}</b> (précision ${fmt1(S.ph[ph[0][0]])}).`);
  const errTop = ERRS.map(([k, l]) => ({ l, v: S.err[k] || 0 })).sort((a, b) => b.v - a.v)[0];
  if (S.nA && errTop.v > 0) weak.push(`Erreur la plus fréquente : <b>${esc(errTop.l.toLowerCase())}</b> (${fmt1(errTop.v * 10)} pour 10 parties).`);
  const tcScores = TCS.slice(1).map(([k, l]) => { const rs = S.rows.filter(r => r.tc === k); return { l, n: rs.length, s: rs.length ? (rs.filter(r => r.res === 'V').length + rs.filter(r => r.res === 'N').length / 2) / rs.length : 0 }; }).filter(x => x.n >= 5).sort((a, b) => a.s - b.s);
  if (tcScores.length >= 2) weak.push(`Cadence où il marque le moins : <b>${esc(tcScores[0].l.toLowerCase())}</b> (${Math.round(tcScores[0].s * 100)} % des points).`);
  const losses = S.rows.filter(r => r.res === 'D');
  const onTime = losses.filter(r => /temps/.test(r.term || '')).length;
  if (losses.length >= 5 && onTime / losses.length >= 0.25) weak.push(`Il perd souvent au temps : <b>${pct(onTime, losses.length)} %</b> de ses défaites. Une partie longue et compliquée peut le gêner.`);
  cards.push(`<div class="pcard2"><h4>Ses points faibles</h4>${weak.length ? `<ul>${weak.map(w => `<li>${w}</li>`).join('')}</ul>` : `<p class="muted small">Il faut des parties analysées : lance « Tout analyser » dans l’onglet Parties.</p>`}</div>`);
  // sa forme
  const f = formOf(rowsAll);
  cards.push(`<div class="pcard2"><h4>Sa forme du moment</h4>${f.last10.length ? `<p class="last10">${f.last10.map(r => `<span class="res ${r.res}">${r.res}</span>`).join('')}</p>
    ${f.trends.length ? `<p class="small">${f.trends.map(t => `${TC_LABEL[t.k]} ${t.now} (<b class="${t.delta >= 0 ? 'up' : 'down'}">${t.delta >= 0 ? '+' : ''}${t.delta}</b> en 30 j)`).join(' · ')}</p>` : ''}` : '<p class="muted small">Pas de partie récente.</p>'}</div>`);
  return `<h3 class="ssec">Préparer un match contre ${esc(name)}</h3><div class="prep">${cards.join('')}</div>`;
}

// ---- Comparaison avec moi ----
function compareSection(him, me, hisName) {
  if (!me.n) return '';
  const rows = [
    ['Parties', me.n, him.n, null, v => String(v)],
    ['Parties analysées', me.nA, him.nA, null, v => String(v)],
    ['Points marqués', me.score, him.score, 1, v => (v == null ? '–' : Math.round(v * 100) + ' %')],
    ['Précision moyenne', me.acc, him.acc, 1, fmt1],
    ['Note de partie moyenne', me.elo, him.elo, 1, v => (v == null ? '–' : String(Math.round(v)))],
    ...PHASES.map(([k, l]) => [`Précision : ${l.toLowerCase()}`, me.ph[k], him.ph[k], 1, fmt1]),
    ['Gaffes par partie', me.per('blunder'), him.per('blunder'), -1, fmt2],
    ['Erreurs par partie', me.per('mistake'), him.per('mistake'), -1, fmt2],
    ['Coups brillants par partie', me.per('brilliant'), him.per('brilliant'), 1, fmt2],
  ];
  return `<h3 class="ssec">Toi et ${esc(hisName)}</h3><div class="scard">
    <table class="ctable2"><tr><th></th><th><i style="background:${SERIES[0]}"></i>Toi</th><th><i style="background:${SERIES[1]}"></i>${esc(hisName)}</th></tr>${rows.map(([l, a, b, dir, f]) => {
      const better = dir && a != null && b != null && a !== b ? ((a > b) === (dir > 0) ? 'a' : 'b') : null;
      return `<tr><th>${esc(l)}</th><td class="${better === 'a' ? 'win' : ''}">${esc(f(a))}</td><td class="${better === 'b' ? 'win' : ''}">${esc(f(b))}</td></tr>`;
    }).join('')}</table>
    <p class="muted small">Mêmes filtres pour vous deux (période, cadence). En gras : le meilleur des deux.</p>
  </div>`;
}

// ---- Rendu ----
let resizeHook = null;
export async function renderStatsView(el, ctx) {
  const { subject, names, allGames, loading } = ctx;
  await loadOpenings();
  if (!subject) {
    el.innerHTML = `<div class="sview"><div class="scard empty"><p>Choisis d’abord un joueur dans l’onglet Joueurs.</p><button class="btn blue" data-tabgo="players">Aller aux joueurs</button></div></div>`;
    return;
  }
  const who = subject.key === 'me' ? 'me' : 'other';
  if (F.account && !subject.accounts.includes(F.account)) F.account = null;
  const rowsAll = rowsFor(subject.accounts, allGames);
  const rows = filterRows(rowsAll).sort((a, b) => a.t - b.t);
  const S = aggregate(rows);
  const title = subject.key === 'me' && names.length > 1 ? 'Moi' : names[0];
  const width = Math.min(el.clientWidth || 360, 760) - 34;
  const accN = subject.accounts.length > 1 ? chips('acc', [[null, 'Tous les comptes'], ...subject.accounts.map((u, i) => [u, names[i]])], F.account) : '';
  let h = `<div class="sview">
    <div class="shead"><h2>${esc(title)}</h2>${who === 'other' ? '<button class="btn dark small" data-tabgo="players">Changer</button>' : ''}</div>
    <div class="sfilters">${chips('period', PERIODS.map(p => [p[0], p[1]]), F.period)}${chips('tc', TCS, F.tc)}${accN}</div>`;
  if (!allGames) {
    h += `<div class="snote"><p class="small">${S.nA ? `Calculé sur les ${plural(S.nA, 'partie analysée', 'parties analysées')} de la période.` : 'Aucune partie analysée sur cette période.'} Charge toutes les parties pour avoir aussi les résultats, les ouvertures et le classement de celles pas encore analysées.</p>
      <button class="btn dark small" type="button" data-loadall ${loading ? 'disabled' : ''}>${loading ? 'Chargement…' : 'Charger toutes les parties'}</button></div>`;
  } else if (S.n && S.nA < S.n) {
    h += `<div class="snote"><p class="small">${S.nA} des ${S.n} parties de la période sont analysées : la précision, les coups et les erreurs portent sur celles-là. Le reste se complète avec « Tout analyser » (onglet Parties).</p></div>`;
  }
  if (!S.n) {
    h += `<div class="scard empty"><p>Aucune partie pour ces filtres.</p></div></div>`;
    el.innerHTML = h;
    bind(el, ctx);
    return;
  }
  h += `<div class="tiles">${tile(fmt1(S.acc), 'Précision moy.', S.nA ? plural(S.nA, 'partie analysée', 'parties analysées') : 'aucune analyse')}
    ${tile(S.elo == null ? '–' : String(Math.round(S.elo)), 'Note de partie moy.', 'estimée')}
    ${tile(S.score == null ? '–' : Math.round(S.score * 100) + ' %', 'Points marqués', `${S.res.V} V · ${S.res.N} N · ${S.res.D} D`)}
    ${recordTile(subject.accounts, rowsAll)}</div>`;
  if (who === 'other') h += prepSection(S, filterRows(rowsAll, { usePeriod: false }), names[0]);
  if (who === 'other') {
    const mine = myAccounts().map(p => p.u);
    if (mine.length) {
      const meRows = filterRows(rowsFor(mine, null)).filter(r => !subject.accounts.includes(r.account));
      h += compareSection(S, aggregate(meRows), names[0]);
    }
  }
  h += progressSection(S, width);
  if (who === 'me') h += formSection(rowsAll.filter(r => (F.tc === 'all' || r.tc === F.tc) && (!F.account || r.account === F.account)), who, S.acc);
  h += movesSection(S, who) + phasesSection(S, who) + errorsSection(S, who) + openingsSection(S, who) + contextSection(S);
  h += '</div>';
  charts.clear();
  el.innerHTML = h;
  attachCharts(el);
  bind(el, ctx);
  if (!resizeHook) {
    let t = 0;
    resizeHook = () => { clearTimeout(t); t = setTimeout(() => { if (document.body.dataset.tab === 'stats') renderStatsView(el, resizeHook.ctx); }, 250); };
    window.addEventListener('resize', resizeHook);
  }
  resizeHook.ctx = ctx;
}

function bind(el, ctx) {
  el.onclick = e => {
    const b = e.target.closest('[data-period],[data-tc],[data-acc],[data-loadall]');
    if (!b) return;
    if (b.dataset.loadall !== undefined) { b.disabled = true; b.textContent = 'Chargement…'; ctx.onLoadAll(); return; }
    if (b.dataset.period !== undefined) F.period = b.dataset.period;
    if (b.dataset.tc !== undefined) F.tc = b.dataset.tc;
    if (b.dataset.acc !== undefined) F.account = b.dataset.acc || null;
    renderStatsView(el, ctx);
  };
}
