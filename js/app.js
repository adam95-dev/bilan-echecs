// Application « Bilan » : analyse de parties Chess.com avec Stockfish.
import { Chess } from './chess.js';
import { $, esc, sanFr, evalText, evalShort, winPct, monthLabel, dateLabel, toast, colorName, PIECE } from './util.js';
import { CLS, SUMMARY_ORDER, NOTABLE, BAD, clsIcon, COACH_SVG } from './icons.js';
import { Engine } from './engine.js';
import { loadOpenings, nameAt, trOpening, bookMoves, mainLineFrom, isBook } from './openings.js';
import { parsePgn, analysePositions, buildReview, pvToSan, playUci, quickClass, terminal, lineEv, sameMove, eloFromAccuracy, CLASSIF_VERSION } from './analysis.js';
import { explainMove, summaryText, lineText, claudePrompt, moveNo } from './explain.js';
import { getProfile, getArchives, getMonthGames, getAllGames, gameFromPgn } from './chesscom.js';
import { Board } from './board.js';
import { EvalGraph } from './graph.js';
import { store, saveAnalysis, loadAnalysis, analysedIndex, clearAnalyses, summaries, saveSummary, clearSummaries } from './store.js';
import { play, setSound } from './sound.js';

{
const LEVELS = {
  rapide: { depth: 11, movetime: 800, label: 'Rapide' },
  normale: { depth: 14, movetime: 1500, label: 'Normale' },
  approfondie: { depth: 18, movetime: 4000, label: 'Approfondie' },
};
const DEFAULTS = { level: 'normale', cloud: true, theme: 'green', sound: true, arrows: true };

const S = {
  user: store.get('user', ''),
  settings: { ...DEFAULTS, ...store.get('settings', {}) },
  profile: null, archives: [], games: [],
  game: null, parsed: null, positions: null, review: null, openingAt: [],
  ply: 0, mode: 'summary', analysing: false, progress: 0, abort: null, engineReady: false,
  variation: null, retry: null, liveJob: null, explained: null,
};
setSound(S.settings.sound);

const engine = new Engine('engine/stockfish-19-lite-single.js');
const board = new Board($('#board'), { onMove: onBoardMove });
const graphEl = document.createElement('div');
const graph = new EvalGraph(graphEl, { onSeek: ply => { if (S.variation) exitVariation(false); goto(ply); } });
const panel = $('#panel');
applyTheme();

const ICON = {
  chat: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 3h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3.5V14H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/></svg>',
  book: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M3 4.2c2.6-1 4.8-.7 6.5.7v11c-1.7-1.3-3.9-1.6-6.5-.7zM17 4.2c-2.6-1-4.8-.7-6.5.7v11c1.7-1.3 3.9-1.6 6.5-.7z"/></svg>',
  retry: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M15.5 10a5.5 5.5 0 1 1-1.8-4.1"/><path fill="currentColor" d="M16.8 3.2v5h-5z"/></svg>',
  star: '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M10 2l2.4 5 5.4.7-4 3.8 1 5.4L10 14.3 5.2 16.9l1-5.4-4-3.8 5.4-.7z"/></svg>',
};

// ---------------------------------------------------------------------------
// Liste des parties
// ---------------------------------------------------------------------------
const PAGE = 60;
// (si une ancienne page index.html est encore en cache, on crée les zones qui manquent)
for (const [id, cls] of [['filters', 'filters'], ['scanBar', 'scan-bar']]) {
  if (!document.getElementById(id)) { const d = document.createElement('div'); d.id = id; d.className = cls; d.hidden = true; $('#listMsg').before(d); }
}
Object.assign(S, { period: 0, filter: 'all', shown: PAGE, loadToken: 0, scan: null });
const byDate = (a, b) => b.endTime - a.endTime;

$('#userInput').value = S.user;
$('#userForm').addEventListener('submit', e => {
  e.preventDefault();
  const u = $('#userInput').value.trim();
  if (!u) { $('#userInput').focus(); return; }
  connect(u);
});
$('#monthSel').addEventListener('change', () => {
  const v = $('#monthSel').value;
  S.period = v === 'all' ? 'all' : +v;
  store.set('period', v === 'all' ? 'all' : 'month');
  loadPeriod();
});

async function connect(user) {
  S.user = user;
  store.set('user', user);
  stopScan();
  S.loadToken++;
  S.games = [];
  setListMsg('Connexion à Chess.com…');
  $('#gameList').innerHTML = '';
  renderFilters(); renderScanBar();
  try {
    const [profile, archives] = await Promise.all([getProfile(user).catch(() => null), getArchives(user)]);
    S.profile = profile;
    S.archives = archives;
    renderProfile();
    if (!archives.length) { setListMsg('Aucune partie trouvée pour ce compte.'); $('#monthSel').innerHTML = ''; return; }
    $('#monthSel').innerHTML = '<option value="all">Toutes les parties</option>' +
      archives.map((a, i) => `<option value="${i}">${esc(monthLabel(a.y, a.m))}</option>`).join('');
    S.period = store.get('period', 'month') === 'all' ? 'all' : 0;
    $('#monthSel').value = String(S.period);
    await loadPeriod();
  } catch (e) {
    S.profile = null; renderProfile();
    setListMsg(e.message);
  }
}

// Charge le mois choisi, ou toutes les parties (mois par mois, la liste se remplit au fur et à mesure).
async function loadPeriod() {
  const token = ++S.loadToken;
  stopScan();
  S.games = [];
  S.shown = PAGE;
  $('#gameList').innerHTML = '';
  renderFilters(); renderScanBar();
  try {
    if (S.period === 'all') {
      const n = S.archives.length;
      setListMsg(`Chargement de toutes tes parties… (0 / ${n} mois)`);
      let last = 0;
      const games = await getAllGames(S.archives, S.user, {
        isCancelled: () => token !== S.loadToken,
        onMonth: (g, done) => {
          if (token !== S.loadToken) return;
          S.games.push(...g);
          setListMsg(`Chargement de toutes tes parties… (${done} / ${n} mois)`);
          if (Date.now() - last > 400) { last = Date.now(); S.games.sort(byDate); renderGameList({ loading: true, keepScroll: true }); }
        },
      });
      if (token !== S.loadToken) return;
      S.games = games;
    } else {
      const a = S.archives[S.period];
      if (!a) return;
      setListMsg('Chargement des parties…');
      const games = await getMonthGames(a, S.user);
      if (token !== S.loadToken) return;
      S.games = games;
    }
    renderGameList({ keepScroll: true });
    refreshSummaries();
  } catch (e) {
    if (token === S.loadToken) setListMsg(e.message);
  }
}

function setListMsg(msg) { $('#listMsg').textContent = msg; $('#listMsg').hidden = !msg; }

function renderProfile() {
  const p = S.profile;
  if (!p) { $('#profile').innerHTML = ''; return; }
  const ava = p.avatar ? `<img src="${esc(p.avatar)}" alt="" class="ava">` : `<span class="ava ini">${esc((p.username || S.user)[0].toUpperCase())}</span>`;
  $('#profile').innerHTML = `${ava}<div><strong>${esc(p.username || S.user)}</strong><span>Compte Chess.com connecté</span></div>`;
}

// ---- Filtres ----
const resultOf = g => (g.result === '1/2-1/2' ? 'N' : ((g.result === '1-0') === (g.userColor !== 'b')) ? 'V' : 'D');
const brillOf = id => summaries()[id]?.b || 0;
const FILTERS = [['all', 'Toutes'], ['brilliant', 'Brillants'], ['V', 'Victoires'], ['D', 'Défaites'], ['N', 'Nulles']];
const matches = (g, f) => f === 'all' || (f === 'brilliant' ? brillOf(g.id) > 0 : resultOf(g) === f);

function renderFilters() {
  const el = $('#filters');
  if (!S.games.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = FILTERS.map(([k, label]) => {
    const n = k === 'all' ? S.games.length : S.games.filter(g => matches(g, k)).length;
    const on = S.filter === k;
    return `<button type="button" class="fchip${on ? ' on' : ''}${k === 'brilliant' ? ' br' : ''}" data-f="${k}" aria-pressed="${on}">${k === 'brilliant' ? clsIcon('brilliant', 16) : ''}${label}<span class="n">${n}</span></button>`;
  }).join('');
}
$('#filters').addEventListener('click', e => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  S.filter = b.dataset.f;
  S.shown = PAGE;
  renderGameList();
  $('#gameList').scrollTop = 0;
});

function gameItem(g, done) {
  const me = g.userColor;
  const opp = me === 'b' ? g.white : g.black;
  const res = resultOf(g);
  const nb = brillOf(g.id);
  const br = nb ? `<span class="g-br" title="${nb} coup${nb > 1 ? 's' : ''} brillant${nb > 1 ? 's' : ''}">${clsIcon('brilliant', 20)}${nb > 1 ? `<b>×${nb}</b>` : ''}</span>` : '';
  const tag = done.has(g.id) && !nb ? '<span class="g-tag">✓ analysée</span>' : '';
  const cur = S.game?.id === g.id ? ' cur' : '';
  return `<li><button class="game${cur}" data-id="${esc(g.id)}">
      <span class="res ${res}" title="${res === 'V' ? 'Victoire' : res === 'D' ? 'Défaite' : 'Nulle'}">${res}</span>
      <span class="g-main"><span class="g-opp"><i class="dot ${me || 'w'}"></i>${esc(opp.name)} <em>(${esc(opp.rating ?? '?')})</em></span>
      <span class="g-meta">${esc([g.timeClass, dateLabel(g.endTime), g.termination].filter(Boolean).join(' · '))}</span></span>${br}${tag}</button></li>`;
}

function renderGameList({ loading = false, keepScroll = false } = {}) {
  renderFilters();
  renderScanBar();
  const ul = $('#gameList');
  const top = ul.scrollTop;
  const done = analysedIndex();
  const list = S.games.filter(g => matches(g, S.filter));
  if (!loading) {
    if (!S.games.length) setListMsg(S.period === 'all' ? 'Aucune partie trouvée.' : 'Aucune partie ce mois-ci.');
    else if (!list.length && S.filter !== 'brilliant') setListMsg('Aucune partie pour ce filtre.');
    else setListMsg('');
  }
  let h = '', lastMonth = '';
  for (const g of list.slice(0, S.shown)) {
    if (S.period === 'all') {
      const d = new Date(g.endTime);
      const label = monthLabel(d.getFullYear(), d.getMonth() + 1);
      if (label !== lastMonth) { h += `<li class="mhead">${esc(label)}</li>`; lastMonth = label; }
    }
    h += gameItem(g, done);
  }
  if (list.length > S.shown) h += `<li><button type="button" class="btn dark more" data-more>Afficher plus (${plural(list.length - S.shown, 'autre', 'autres')})</button></li>`;
  ul.innerHTML = h;
  if (keepScroll) ul.scrollTop = top;
}
$('#gameList').addEventListener('click', e => {
  if (e.target.closest('[data-more]')) { S.shown += 100; renderGameList({ keepScroll: true }); return; }
  const b = e.target.closest('.game');
  if (!b) return;
  const g = S.games.find(x => x.id === b.dataset.id);
  if (g) openGame(g);
});

// ---- Coups brillants : résumé par partie, recherche en série ----
function recordSummary(game, review) {
  if (!game || !game.url) return; // exemple ou PGN collé
  const me = game.userColor;
  const cnt = k => (me ? review.counts[me]?.[k] : (review.counts.w[k] || 0) + (review.counts.b[k] || 0)) || 0;
  saveSummary(game.id, { b: cnt('brilliant'), g: cnt('great'), v: CLASSIF_VERSION });
}
const cachedPositions = (g, parsed) => {
  const c = loadAnalysis(g.id);
  return c?.p?.length === parsed.moves.length + 1 && c.p.every(Boolean) ? c.p : null;
};

// Met à jour les résumés des parties déjà analysées (après un changement des règles de classement).
let refreshing = false;
async function refreshSummaries() {
  if (refreshing) return;
  refreshing = true;
  try {
    await loadOpenings();
    const sums = summaries(), done = analysedIndex();
    let changed = false;
    for (const g of S.games.filter(x => done.has(x.id) && sums[x.id]?.v !== CLASSIF_VERSION)) {
      try {
        const parsed = parsePgn(g.pgn);
        const pos = cachedPositions(g, parsed);
        if (pos) { recordSummary(g, buildReview(parsed, pos)); changed = true; }
      } catch { /* partie illisible */ }
      await new Promise(r => setTimeout(r, 0));
    }
    if (changed) renderGameList({ keepScroll: true });
  } finally { refreshing = false; }
}

const scanTodo = () => S.games.filter(g => summaries()[g.id]?.v !== CLASSIF_VERSION);
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function renderScanBar() {
  const bar = $('#scanBar');
  if (!S.games.length || (S.filter !== 'brilliant' && !S.scan)) { bar.hidden = true; return; }
  bar.hidden = false;
  if (S.scan) {
    const { done, total } = S.scan;
    bar.innerHTML = `<div class="scan-txt">${clsIcon('brilliant', 18)}<span>Recherche des coups brillants… ${done} / ${total}</span></div>
      <div class="progress"><div class="bar" style="width:${Math.round(done / Math.max(1, total) * 100)}%"></div></div>
      <button class="btn dark small" type="button" data-scan="stop">Arrêter</button>`;
    return;
  }
  const todo = scanTodo().length;
  const found = S.games.filter(g => brillOf(g.id) > 0).length;
  bar.innerHTML = `<p>${found ? `${plural(found, 'partie', 'parties')} avec au moins un de tes coups brillants.` : 'Aucun de tes coups brillants trouvé pour l’instant.'}
    ${todo ? `L’appli le sait seulement après avoir analysé la partie : ${plural(todo, 'partie n’est', 'parties ne sont')} pas encore analysée${todo > 1 ? 's' : ''}.` : 'Toutes les parties de la liste sont analysées.'}</p>
    ${todo ? `<button class="btn green small" type="button" data-scan="start">${clsIcon('brilliant', 16)} Chercher dans ${plural(todo, 'partie', 'parties')}</button>
    <p class="muted small">Environ 10 à 30 secondes par partie. Tu peux arrêter quand tu veux, rien n’est perdu.</p>` : ''}`;
}
$('#scanBar').addEventListener('click', e => {
  const b = e.target.closest('[data-scan]');
  if (!b) return;
  if (b.dataset.scan === 'start') startScan();
  else { stopScan(); renderGameList({ keepScroll: true }); }
});

async function startScan() {
  if (S.scan) return;
  const todo = scanTodo();
  if (!todo.length) return;
  const scan = S.scan = { ctl: new AbortController(), done: 0, total: todo.length };
  renderScanBar();
  try {
    if (!S.engineReady) { await engine.init(); S.engineReady = true; }
    await loadOpenings();
    const lv = LEVELS[S.settings.level] || LEVELS.normale;
    for (const g of todo) {
      if (scan.ctl.signal.aborted) break;
      let parsed = null;
      try { parsed = parsePgn(g.pgn); } catch { /* PGN illisible */ }
      if (parsed?.moves.length) {
        let pos = cachedPositions(g, parsed);
        const fresh = !pos;
        if (fresh) pos = await analysePositions(parsed, engine, { depth: lv.depth, movetime: lv.movetime, useCloud: S.settings.cloud, signal: scan.ctl.signal });
        const review = buildReview(parsed, pos);
        if (fresh) saveAnalysis(g.id, S.settings.level, pos, accOf(review));
        recordSummary(g, review);
      } else saveSummary(g.id, { b: 0, g: 0, v: CLASSIF_VERSION });
      scan.done++;
      if (S.scan === scan) renderGameList({ keepScroll: true });
    }
  } catch (e) {
    if (e.name !== 'AbortError') toast(e.message || String(e));
  } finally {
    if (S.scan === scan) { S.scan = null; renderGameList({ keepScroll: true }); }
  }
}
function stopScan() {
  if (!S.scan) return false;
  S.scan.ctl.abort();
  S.scan = null;
  return true;
}
const accOf = R => ({ w: R.accuracy.w && +R.accuracy.w.toFixed(1), b: R.accuracy.b && +R.accuracy.b.toFixed(1) });

// ---------------------------------------------------------------------------
// Ouverture d'une partie et analyse
// ---------------------------------------------------------------------------
async function openGame(game) {
  stopAnalysis();
  cancelLive();
  if (stopScan()) { toast('Recherche des coups brillants en pause : tu pourras la reprendre.'); renderScanBar(); }
  let parsed;
  try { parsed = parsePgn(game.pgn); } catch { toast('Ce PGN est illisible.'); return; }
  if (!parsed.moves.length) { toast('Cette partie ne contient aucun coup.'); return; }
  Object.assign(S, { game, parsed, positions: new Array(parsed.moves.length + 1).fill(null), review: null, mode: 'summary', variation: null, retry: null, explained: null });
  S.ply = parsed.moves.length;
  board.setOrientation(game.userColor || 'w');
  document.body.classList.add('view-game');
  if (location.hash !== '#partie') history.pushState({ g: 1 }, '', '#partie');
  document.querySelectorAll('.game.cur').forEach(x => x.classList.remove('cur'));
  document.querySelector(`.game[data-id="${CSS.escape(game.id)}"]`)?.classList.add('cur');
  await loadOpenings();
  computeOpenings();
  updateBoard();
  const cached = loadAnalysis(game.id);
  if (cached?.p?.length === parsed.moves.length + 1 && cached.p.every(Boolean)) {
    S.positions = cached.p;
    finishAnalysis(false);
  } else {
    runAnalysis();
  }
  window.scrollTo({ top: 0 });
}

function computeOpenings() {
  let cur = null;
  S.openingAt = [null];
  S.parsed.moves.forEach((m, i) => {
    if (i < 40) { const n = nameAt(m.after); if (n) cur = n; }
    S.openingAt.push(cur);
  });
}

async function runAnalysis() {
  const ctl = new AbortController();
  S.abort = ctl;
  S.analysing = true;
  S.progress = 0;
  renderPanel();
  try {
    if (!S.engineReady) { await engine.init(); S.engineReady = true; }
    const lv = LEVELS[S.settings.level] || LEVELS.normale;
    const pos = await analysePositions(S.parsed, engine, {
      depth: lv.depth, movetime: lv.movetime, useCloud: S.settings.cloud, signal: ctl.signal,
      cached: S.positions?.some(Boolean) ? S.positions : null,
      onProgress: (i, n, arr) => {
        if (S.abort !== ctl) return;
        S.positions = arr; S.progress = i / n;
        updateProgress();
      },
    });
    if (S.abort !== ctl) return;
    S.positions = pos;
    S.analysing = false; S.abort = null;
    finishAnalysis(true);
  } catch (e) {
    if (S.abort !== ctl) return;
    S.analysing = false; S.abort = null;
    if (e.name !== 'AbortError') {
      panel.innerHTML = `<div class="card err"><h3>L’analyse a échoué</h3><p>${esc(e.message || e)}</p><button class="btn green" data-act="reanalyse">Réessayer</button></div>`;
    }
  }
}
function stopAnalysis() {
  if (S.abort) { S.abort.abort(); S.abort = null; }
  S.analysing = false;
}

function finishAnalysis(save) {
  S.review = buildReview(S.parsed, S.positions);
  if (save) saveAnalysis(S.game.id, S.settings.level, S.positions, accOf(S.review));
  recordSummary(S.game, S.review);
  if (S.games.some(g => g.id === S.game.id)) renderGameList({ keepScroll: true });
  updateBoard();
  renderPanel();
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
function goto(ply, { sound = true } = {}) {
  if (!S.parsed) return;
  const n = S.parsed.moves.length;
  ply = Math.max(0, Math.min(n, ply));
  const prev = S.ply;
  S.ply = ply;
  S.retry = null;
  if (S.review && S.mode === 'summary' && ply !== n) S.mode = 'review';
  let anim = null;
  if (ply === prev + 1) anim = moveAnim(S.parsed.moves[ply - 1], false);
  else if (ply === prev - 1) anim = moveAnim(S.parsed.moves[prev - 1], true);
  updateBoard(anim);
  if (sound && ply === prev + 1) moveSound(S.parsed.moves[ply - 1]);
  renderPanel();
}
function moveAnim(m, reverse) {
  const a = [{ from: reverse ? m.to : m.from, to: reverse ? m.from : m.to }];
  if (m.flags.includes('k') || m.flags.includes('q')) {
    const r = m.color === 'w' ? '1' : '8';
    const [rf, rt] = m.flags.includes('k') ? ['h' + r, 'f' + r] : ['a' + r, 'd' + r];
    a.push(reverse ? { from: rt, to: rf } : { from: rf, to: rt });
  }
  return a;
}
function moveSound(m, cls) {
  if (cls && BAD.has(cls) && (cls === 'blunder' || cls === 'miss')) return play('bad');
  if (m.san.includes('+') || m.san.includes('#')) return play('check');
  play(m.captured ? 'capture' : 'move');
}

function nav(dir) {
  if (S.retry) return;
  if (S.variation) {
    const v = S.variation;
    const t = dir === 'first' ? 0 : dir === 'last' ? v.fens.length - 1 : v.idx + (dir === 'next' ? 1 : -1);
    if (t < 0) { exitVariation(true); return; }
    if (t > v.fens.length - 1) return;
    gotoVar(t);
    return;
  }
  if (!S.parsed) return;
  const t = { first: 0, last: S.parsed.moves.length, next: S.ply + 1, prev: S.ply - 1 }[dir];
  goto(t);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-nav]');
  if (!b) return;
  if (b.dataset.nav === 'flip') { board.flip(); updateBoard(); renderPlayers(); return; }
  nav(b.dataset.nav);
});
document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select,dialog')) return;
  const k = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last', ArrowUp: 'first', ArrowDown: 'last' }[e.key];
  if (k) { e.preventDefault(); nav(k); }
  else if (e.key === 'f') { board.flip(); updateBoard(); renderPlayers(); }
  else if (e.key === 'Escape' && S.variation) exitVariation(true);
});

// ---------------------------------------------------------------------------
// Échiquier, barre d'évaluation, joueurs
// ---------------------------------------------------------------------------
function currentState() {
  if (S.retry) {
    const m = S.parsed.moves[S.retry.ply - 1];
    const tried = S.retry.tried;
    return tried ? { fen: tried.after, last: tried, cls: S.retry.cls, ev: S.retry.ev }
      : { fen: m.before, last: S.retry.ply > 1 ? S.parsed.moves[S.retry.ply - 2] : null, ev: S.positions[S.retry.ply - 1]?.ev };
  }
  if (S.variation) {
    const v = S.variation;
    return { fen: v.fens[v.idx], last: v.idx ? v.moves[v.idx - 1] : (v.base ? S.parsed.moves[v.base - 1] : null), cls: v.idx ? v.cls[v.idx - 1] : null, ev: v.P[v.idx]?.ev ?? (v.idx === 0 ? S.positions[v.base]?.ev : null), live: v.live };
  }
  const p = S.ply;
  const m = p ? S.parsed.moves[p - 1] : null;
  const r = S.review && p ? S.review.moves[p - 1] : null;
  return { fen: m ? m.after : S.parsed.startFen, last: m, cls: r?.cls, ev: S.positions?.[p]?.ev, r };
}

function updateBoard(anim = null) {
  if (!S.parsed) { board.set(new Chess().fen()); setEvalBar(null); renderPlayers(); return; }
  const st = currentState();
  const ch = new Chess(st.fen);
  let check = null;
  if (ch.inCheck()) {
    const b = ch.board();
    for (const row of b) for (const p of row) if (p && p.type === 'k' && p.color === ch.turn()) check = p.square;
  }
  const arrows = [];
  if (S.settings.arrows && !S.retry) {
    if (!S.variation && st.r && !['best', 'brilliant', 'great', 'book', 'forced'].includes(st.r.cls) && S.positions[S.ply - 1]?.lines[0]) {
      const u = S.positions[S.ply - 1].lines[0].uci;
      arrows.push({ from: u.slice(0, 2), to: u.slice(2, 4), color: 'rgba(129,182,76,.85)' });
    }
  }
  if (S.retry?.showSolution) {
    const u = S.positions[S.retry.ply - 1].lines[0].uci;
    arrows.push({ from: u.slice(0, 2), to: u.slice(2, 4), color: 'rgba(129,182,76,.85)' });
  }
  board.set(st.fen, {
    lastMove: st.last ? { from: st.last.from, to: st.last.to } : null,
    cls: st.cls, animate: anim, arrows, check,
  });
  const canPlay = !S.analysing && S.engineReady || (!S.analysing && S.review);
  if (S.retry) board.setInteractive(S.retry.tried ? null : S.parsed.moves[S.retry.ply - 1].color);
  else board.setInteractive(canPlay ? ch.turn() : null);
  setEvalBar(st.ev);
  graph.setCursor(S.variation ? S.variation.base : S.retry ? S.retry.ply - 1 : S.ply);
  renderPlayers();
  renderVarBar();
}

function setEvalBar(ev) {
  const bar = $('#evalBar');
  const w = ev ? winPct(ev) : 50;
  const flipped = board.orientation === 'b';
  bar.classList.toggle('flipped', flipped);
  bar.querySelector('.fill').style.height = `${w}%`;
  const t = bar.querySelector('.ev-txt');
  t.textContent = ev ? evalShort(ev) : '';
  t.className = 'ev-txt ' + (w >= 50 ? 'for-w' : 'for-b');
}

const START_COUNT = { p: 8, n: 2, b: 2, r: 2, q: 1 };
function capturedHtml(fen, color) {
  // pièces de `color` capturées par l'adversaire
  const counts = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  for (const ch of fen.split(' ')[0]) {
    const t = ch.toLowerCase();
    if (counts[t] === undefined) continue;
    if ((ch === ch.toUpperCase()) === (color === 'w')) counts[t]++;
  }
  let h = '';
  for (const t of ['p', 'n', 'b', 'r', 'q']) {
    const miss = Math.max(0, START_COUNT[t] - counts[t]);
    for (let k = 0; k < miss; k++) h += `<i class="cp ${color}${t.toUpperCase()}"></i>`;
  }
  return h;
}
function materialOf(fen, color) {
  let s = 0;
  for (const ch of fen.split(' ')[0]) {
    const t = ch.toLowerCase();
    if (!PIECE[t] || t === 'k') continue;
    s += ((ch === ch.toUpperCase()) === (color === 'w') ? 1 : -1) * PIECE[t].val;
  }
  return s;
}
function clockAt(color) {
  if (!S.parsed) return '';
  let last = '';
  S.parsed.moves.slice(0, S.ply).forEach(m => { if (m.color === color && m.clock) last = m.clock; });
  return last.replace(/^0:0?/, '').replace(/\.\d+$/, '');
}
function renderPlayers() {
  const g = S.game;
  const top = board.orientation === 'w' ? 'b' : 'w';
  const fen = S.parsed ? currentState().fen : new Chess().fen();
  for (const [el, color] of [[$('#pTop'), top], [$('#pBot'), top === 'w' ? 'b' : 'w']]) {
    const p = g ? (color === 'w' ? g.white : g.black) : { name: color === 'w' ? 'Blancs' : 'Noirs' };
    const isMe = g && g.userColor === color;
    const ava = isMe && S.profile?.avatar ? `<img class="ava" src="${esc(S.profile.avatar)}" alt="">` : `<span class="ava ini ${color}">${esc((p.name || '?')[0].toUpperCase())}</span>`;
    const diff = materialOf(fen, color);
    const clock = clockAt(color);
    el.innerHTML = `${ava}<span class="pname">${esc(p.name)}</span>${p.rating ? `<span class="prating">(${esc(p.rating)})</span>` : ''}
      <span class="caps">${capturedHtml(fen, color === 'w' ? 'b' : 'w')}${diff > 0 ? `<b>+${diff}</b>` : ''}</span>
      ${clock ? `<span class="clock ${color}">${esc(clock)}</span>` : ''}`;
  }
}

// ---------------------------------------------------------------------------
// Panneau de droite
// ---------------------------------------------------------------------------
function coachRow(inner, extra = '') {
  return `<div class="coach-row ${extra}"><div class="coach-ava">${COACH_SVG}</div><div class="bubble">${inner}</div></div>`;
}

function renderPanel() {
  if (!S.game) { panel.innerHTML = welcomeHtml(); return; }
  if (!S.review) { panel.innerHTML = analysingHtml(); attachGraph(); updateProgress(); return; }
  panel.innerHTML = S.mode === 'summary' ? summaryHtml() : reviewHtml();
  panel.scrollTop = 0;
  attachGraph();
  const cur = panel.querySelector('.mv.cur');
  if (cur) {
    const box = cur.closest('.mlist');
    const top = cur.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 30) box.scrollTop = top - box.clientHeight / 2;
  }
}
function attachGraph() {
  const slot = panel.querySelector('.graph-slot');
  if (!slot) return;
  slot.appendChild(graphEl);
  const evs = (S.positions || []).map(p => p?.ev || null);
  graph.setData(evs, S.review ? S.review.moves.map(r => r.cls) : [], evs.length);
  graph.setCursor(S.variation ? S.variation.base : S.ply);
}

function welcomeHtml() {
  return `<div class="card welcome">
    ${coachRow(`<p class="big">Salut ! Je suis ton coach.</p><p>Entre ton pseudo Chess.com : je retrouve toutes tes parties et je fais le <strong>bilan</strong> de celle que tu veux, coup par coup, avec Stockfish 19.</p>`)}
    <ul class="feat">
      <li>${clsIcon('brilliant', 22)}<span>Coups brillants, meilleurs coups, imprécisions, erreurs et gaffes</span></li>
      <li>${clsIcon('book', 22)}<span>Coups théoriques et nom de l’ouverture</span></li>
      <li>${clsIcon('best', 22)}<span>Précision de chaque joueur et Elo estimé de la partie</span></li>
      <li>${clsIcon('great', 22)}<span>Suite gagnante, réessayer tes erreurs et « Demander à Claude »</span></li>
    </ul>
    <p class="muted small">Pas besoin de mot de passe : tes parties Chess.com sont publiques, seul ton pseudo suffit.</p>
    <button class="btn dark" data-act="sample">Voir un exemple (partie de l’Opéra, Morphy 1858)</button>
  </div>`;
}

function analysingHtml() {
  const n = S.parsed.moves.length + 1;
  return `<div class="card">
    ${coachRow(`<p class="big">J’analyse la partie…</p><p>${S.engineReady ? 'Stockfish passe chaque position au crible.' : 'Chargement de Stockfish…'}</p>
      <div class="progress"><div class="bar" style="width:${Math.round(S.progress * 100)}%"></div></div>
      <p class="muted small" id="progTxt">${Math.round(S.progress * n)} / ${n} positions · profondeur ${LEVELS[S.settings.level].depth}</p>`)}
    <div class="graph-slot"></div>
  </div>`;
}
function updateProgress() {
  const bar = panel.querySelector('.progress .bar');
  if (!bar) return;
  const n = S.parsed.moves.length + 1;
  bar.style.width = `${Math.round(S.progress * 100)}%`;
  const t = panel.querySelector('#progTxt');
  if (t) t.textContent = `${Math.round(S.progress * n)} / ${n} positions · profondeur ${LEVELS[S.settings.level].depth}${S.settings.cloud ? ' · cloud Lichess pour l’ouverture' : ''}`;
  const evs = S.positions.map(p => p?.ev || null);
  graph.setData(evs, [], evs.length);
  if (!S.engineReady && S.progress > 0) S.engineReady = true;
  if (S.positions[S.ply]) setEvalBar(S.positions[S.ply].ev);
}

function playersHeader() {
  const g = S.game;
  const res = g.result === '1-0' ? '1-0' : g.result === '0-1' ? '0-1' : g.result === '1/2-1/2' ? '½-½' : '*';
  return `<div class="ph"><h2>${ICON.star} Bilan</h2><span class="chip">${esc(res)}${g.termination ? ' · ' + esc(g.termination) : ''}</span></div>`;
}

function statsTable({ compact = false } = {}) {
  const R = S.review, g = S.game;
  // précision de Chess.com quand la partie y a été analysée, sinon notre estimation
  const cc = g.accuracies && g.accuracies.white != null && g.accuracies.black != null;
  const accVal = c => (cc ? +g.accuracies[c === 'w' ? 'white' : 'black'] : R.accuracy[c]);
  const acc = c => (accVal(c) == null ? '–' : accVal(c).toFixed(1));
  const elo = c => (R.elo[c] == null ? '–' : cc ? eloFromAccuracy(accVal(c)) : R.elo[c]);
  const ava = c => {
    const p = c === 'w' ? g.white : g.black;
    return g.userColor === c && S.profile?.avatar ? `<img class="ava" src="${esc(S.profile.avatar)}" alt="">` : `<span class="ava ini ${c}">${esc((p.name || '?')[0].toUpperCase())}</span>`;
  };
  let h = `<table class="stats">`;
  if (!compact) h += `<tr class="players"><th>Joueurs</th><td>${ava('w')}<span>${esc(g.white.name)}</span></td><td></td><td>${ava('b')}<span>${esc(g.black.name)}</span></td></tr>`;
  else h += `<tr class="players small"><th></th><td><span>${esc(g.white.name)}</span></td><td></td><td><span>${esc(g.black.name)}</span></td></tr>`;
  h += `<tr class="acc"><th>Précision${cc ? '' : ' <small>(estimée)</small>'}</th><td><span class="accbox w">${acc('w')}</span></td><td></td><td><span class="accbox b">${acc('b')}</span></td></tr>`;
  h += `<tr class="sub"><th>Elo estimé <small>(très approximatif)</small></th><td>${elo('w')}</td><td></td><td>${elo('b')}</td></tr>`;
  h += `<tr class="sep"><td colspan="4"></td></tr>`;
  for (const k of SUMMARY_ORDER) {
    const w = R.counts.w[k] || 0, b = R.counts.b[k] || 0;
    const col = CLS[k].color;
    h += `<tr class="cnt"><th>${esc(CLS[k].label)}</th><td style="color:${w ? col : ''}">${w}</td><td class="ic">${clsIcon(k, 22)}</td><td style="color:${b ? col : ''}">${b}</td></tr>`;
  }
  if (!compact) {
    h += `<tr class="sep"><td colspan="4"></td></tr>`;
    for (const [ph, label] of [['opening', 'Ouverture'], ['middlegame', 'Milieu de jeu'], ['endgame', 'Finale']]) {
      const w = R.phases.w?.[ph], b = R.phases.b?.[ph];
      if (!w && !b) continue;
      h += `<tr class="phase"><th>${label}</th><td>${w ? clsIcon(w, 24) : ''}</td><td></td><td>${b ? clsIcon(b, 24) : ''}</td></tr>`;
    }
  }
  return h + '</table>';
}

function summaryHtml() {
  const text = summaryText(S.review, S.game, S.game.userColor);
  return `<div class="card sum">
    ${playersHeader()}
    ${coachRow(`<p>${esc(text)}</p>`)}
    <div class="graph-slot"></div>
    ${statsTable()}
    <button class="btn green big" data-act="start-review">Démarrer le bilan</button>
    <button class="btn link" data-act="reanalyse">Relancer l’analyse (${esc(LEVELS[S.settings.level].label.toLowerCase())})</button>
  </div>`;
}

function moveListHtml() {
  const moves = S.parsed.moves, R = S.review;
  let h = '<div class="mlist" role="list">';
  for (let i = 0; i < moves.length; i += 2) {
    h += `<div class="mrow"><span class="mn">${i / 2 + 1}.</span>`;
    for (const k of [i, i + 1]) {
      const m = moves[k];
      if (!m) { h += '<span></span>'; continue; }
      const cls = R.moves[k].cls;
      const ico = NOTABLE.has(cls) ? clsIcon(cls, 15) : '';
      h += `<button class="mv${S.ply === k + 1 && !S.variation ? ' cur' : ''}" data-act="goto" data-ply="${k + 1}">${esc(sanFr(m.san))}${ico}</button>`;
    }
    h += '</div>';
  }
  return h + '</div>';
}

function reviewHtml() {
  let bubble;
  if (S.retry) bubble = retryBubble();
  else if (S.variation) bubble = variationBubble();
  else if (S.ply === 0) bubble = coachRow(`<p class="big">Début de la partie</p><p>Avance coup par coup avec les flèches (ou le clavier ← →) : je commente chaque coup.</p>`);
  else bubble = moveBubble(S.review.moves[S.ply - 1]);
  const op = S.openingAt[S.variation ? S.variation.base : S.ply] || S.openingAt.filter(Boolean).pop();
  const lesson = !S.variation && !S.retry && S.ply && S.review.moves[S.ply - 1].cls === 'book' ? lessonHtml(S.review.moves[S.ply - 1]) : '';
  const nextBad = findKey(1), prevBad = findKey(-1);
  return `<div class="card rev">
    ${playersHeader()}
    ${bubble}
    ${lesson}
    <div class="graph-slot"></div>
    ${moveListHtml()}
    ${op ? `<p class="opening">${ICON.book}<span>${esc(trOpening(op))}</span></p>` : ''}
    <div class="keynav">
      <button class="btn dark small" data-act="key" data-dir="-1" ${prevBad == null ? 'disabled' : ''}>‹ Moment clé</button>
      <button class="btn dark small" data-act="show-summary">Bilan</button>
      <button class="btn dark small" data-act="key" data-dir="1" ${nextBad == null ? 'disabled' : ''}>Moment clé ›</button>
    </div>
    <button class="btn green big next-btn" data-nav="next" ${S.ply >= S.parsed.moves.length || S.retry ? 'disabled' : ''}>Suivant</button>
    ${statsTable({ compact: true })}
  </div>`;
}
function findKey(dir) {
  const me = S.game.userColor;
  const list = S.review.moves.filter(r => (BAD.has(r.cls) || r.cls === 'brilliant' || r.cls === 'great') && (!me || r.move.color === me || r.cls === 'blunder'));
  const cur = S.ply;
  const hit = dir > 0 ? list.find(r => r.ply > cur) : [...list].reverse().find(r => r.ply < cur);
  return hit ? hit.ply : null;
}

function moveBubble(r) {
  const ex = explainMove(r, S.positions, S.game.userColor);
  S.explained = ex;
  const P = S.positions;
  const lineBtn = (l, kind) => {
    if (!l) return '';
    const fen = l.fromPly === 0 ? S.parsed.startFen : S.parsed.moves[l.fromPly - 1].after;
    return `<button class="line-btn ${kind}" data-act="line" data-kind="${kind}"><b>${esc(l.label)}</b> · ${esc(lineText(fen, l.fromPly, l.pv, 6))}</button>`;
  };
  const me = S.game.userColor;
  const canRetry = BAD.has(r.cls) && (!me || r.move.color === me);
  return coachRow(`
    <div class="b-head">${clsIcon(r.cls, 24)}<strong style="color:${CLS[r.cls].color}">${esc(ex.title)}</strong><span class="evchip ${winPct(P[r.ply].ev) >= 50 ? 'w' : 'b'}">${esc(ex.evalLabel)}</span></div>
    <div class="b-sub">${esc(ex.sub)}</div>
    ${ex.paras.map(p => `<p>${esc(p)}</p>`).join('')}
    ${lineBtn(ex.line, 'line')}${lineBtn(ex.alt, 'alt')}
    <div class="b-actions">
      ${canRetry ? `<button class="btn green small" data-act="retry">${ICON.retry} Réessayer</button>` : ''}
      <button class="btn dark small" data-act="ask-claude">${ICON.chat} Demander à Claude</button>
    </div>
    <p class="b-src">${esc(ex.src)}</p>`, `c-${r.cls}`);
}

function lessonHtml(r) {
  const m = r.move;
  const alts = bookMoves(m.before).slice(0, 6);
  const name = trOpening(nameAt(m.after) || S.openingAt[r.ply]);
  if (!alts.length) return '';
  return `<div class="lesson">
    <h4>${ICON.book} Leçon d’ouverture</h4>
    <p>${esc(sanFr(m.san))} est un coup théorique${name ? ` (${esc(name)})` : ''}.</p>
    <div class="alts">${alts.map((a, k) => `<button class="alt" data-act="book-line" data-san="${esc(a.san)}">
      <b>${esc(sanFr(a.san))}</b><span>${esc(trOpening(a.name) || '')}</span>
      ${a.san === m.san ? '<em class="tag played">joué</em>' : ''}${k === 0 ? '<em class="tag top">le plus étudié</em>' : ''}</button>`).join('')}</div>
    <p class="muted small">Classés du plus étudié au moins étudié (nombre de variantes connues). Touchez un coup pour voir la suite principale.</p>
  </div>`;
}

// ---------------------------------------------------------------------------
// Variantes (suite gagnante, exploration libre, leçons)
// ---------------------------------------------------------------------------
function startVariation(base, startFen, uciOrSans, label, { isSan = false } = {}) {
  cancelLive();
  const ch = new Chess(startFen);
  const v = { base, label, fens: [startFen], moves: [], P: [], cls: [], idx: 0 };
  for (const x of uciOrSans) {
    let m;
    if (isSan) { try { m = ch.move(x); } catch { m = null; } } else m = playUci(ch, x);
    if (!m) break;
    v.moves.push(toMove(m));
    v.fens.push(ch.fen());
  }
  v.P[0] = base != null && S.positions[base] ? S.positions[base] : null;
  S.variation = v;
  S.retry = null;
  if (S.mode === 'summary') S.mode = 'review';
  gotoVar(Math.min(1, v.fens.length - 1));
}
const toMove = m => ({ san: m.san, uci: m.lan, from: m.from, to: m.to, piece: m.piece, captured: m.captured, promotion: m.promotion, color: m.color, before: m.before, after: m.after, flags: m.flags });

function gotoVar(i) {
  const v = S.variation;
  const prev = v.idx;
  v.idx = i;
  let anim = null;
  if (i === prev + 1) { anim = moveAnim(v.moves[i - 1], false); moveSound(v.moves[i - 1]); }
  else if (i === prev - 1 && v.moves[prev - 1]) anim = moveAnim(v.moves[prev - 1], true);
  updateBoard(anim);
  renderPanel();
  analyseVar();
}

function exitVariation(render) {
  cancelLive();
  S.variation = null;
  if (render) { updateBoard(); renderPanel(); }
}

function cancelLive() { if (S.liveJob) { S.liveJob.cancel(); S.liveJob = null; } }

// analyse en direct de la position affichée dans la variante
async function analyseVar() {
  cancelLive();
  const v = S.variation;
  if (!v || S.analysing) return;
  const need = [];
  if (v.idx >= 1 && !v.P[v.idx - 1]) need.push(v.idx - 1);
  if (!v.P[v.idx]) need.push(v.idx);
  for (const k of need) {
    if (S.variation !== v) return;
    const fen = v.fens[k];
    const term = terminal(fen);
    if (term) { v.P[k] = { ev: term, lines: [] }; continue; }
    v.live = k === v.idx;
    const job = engine.analyse(fen, {
      depth: 16, movetime: 2500, multipv: 2,
      onInfo: (lines, d) => { if (S.variation === v && v.idx === k && d >= 6) setEvalBar(lineEv(lines[0])); },
    });
    S.liveJob = job;
    const r = await job.promise;
    if (r.cancelled || S.variation !== v) return;
    v.P[k] = { ev: lineEv(r.lines[0]) || { cp: 0 }, lines: r.lines.slice(0, 2), depth: r.depth };
  }
  S.liveJob = null;
  v.live = false;
  // classement du coup affiché
  if (v.idx >= 1 && v.P[v.idx - 1] && v.P[v.idx] && !v.cls[v.idx - 1]) {
    const m = v.moves[v.idx - 1];
    const q = quickClass(m, v.P[v.idx - 1], v.P[v.idx].ev);
    v.cls[v.idx - 1] = q.cls;
    v.q = v.q || [];
    v.q[v.idx - 1] = q;
  }
  if (S.variation === v) { updateBoard(); renderPanel(); }
}

function variationBubble() {
  const v = S.variation;
  const i = v.idx;
  if (i === 0) return coachRow(`<p class="big">${esc(v.label)}</p><p>Avance avec ▶ pour rejouer la suite sur l’échiquier.</p>`);
  const m = v.moves[i - 1];
  const cls = v.cls[i - 1];
  const P = v.P[i];
  const ply = v.base + i;
  const title = `${moveNo(ply, m.color)} ${sanFr(m.san)}${cls ? ' ' + CLS[cls].phrase : ''}`;
  let extra = '';
  if (P && !P.ev.term && P.lines[0]) extra = `<p class="muted">Suite : ${esc(lineText(m.after, ply, P.lines[0].pv, 6))}</p>`;
  return coachRow(`
    <div class="b-head">${cls ? clsIcon(cls, 24) : ''}<strong ${cls ? `style="color:${CLS[cls].color}"` : ''}>${esc(title)}</strong>${P ? `<span class="evchip ${winPct(P.ev) >= 50 ? 'w' : 'b'}">${esc(evalText(P.ev))}</span>` : '<span class="evchip">…</span>'}</div>
    <div class="b-sub">${esc(v.label)}</div>
    ${cls ? '' : '<p class="muted">Stockfish réfléchit…</p>'}
    ${extra}
    <div class="b-actions"><button class="btn dark small" data-act="var-exit">Retour à la partie</button></div>`);
}

function renderVarBar() {
  const bar = $('#varBar');
  const v = S.variation;
  const on = !!(v && v.moves.length);
  document.body.classList.toggle('var-on', on);
  if (!on) { bar.hidden = true; return; }
  bar.hidden = false;
  const items = v.moves.map((m, k) => {
    const ply = v.base + k + 1;
    const num = m.color === 'w' ? `${Math.ceil(ply / 2)}. ` : k === 0 ? `${Math.ceil(ply / 2)}... ` : '';
    return `<button class="vm${k + 1 === v.idx ? ' cur' : ''}" data-vi="${k + 1}">${esc(num + sanFr(m.san))}</button>`;
  }).join(' ');
  bar.innerHTML = `<span class="vb-label">${esc(v.label)} :</span><span class="vb-moves">${items}</span>
    <span class="vb-nav"><button class="btn blue small" data-nav="prev" aria-label="Coup précédent">◀</button><button class="btn blue small" data-nav="next" aria-label="Coup suivant">▶</button></span>
    <button class="btn dark small" data-act="var-exit">Retour à la partie</button>`;
}
$('#varBar').addEventListener('click', e => {
  const b = e.target.closest('[data-vi]');
  if (b) gotoVar(+b.dataset.vi);
  if (e.target.closest('[data-act="var-exit"]')) exitVariation(true);
});

// coup joué sur l'échiquier
function onBoardMove({ from, to, promotion }) {
  if (S.retry) return retryMove(from, to, promotion);
  const st = currentState();
  const ch = new Chess(st.fen);
  let m;
  try { m = ch.move({ from, to, promotion }); } catch { return; }
  if (!S.variation) {
    const next = S.parsed.moves[S.ply];
    if (next && next.uci.slice(0, 4) === m.lan.slice(0, 4) && (next.promotion || '') === (m.promotion || '')) { goto(S.ply + 1); return; }
    startVariation(S.ply, st.fen, [m.lan], 'Variante libre');
    return;
  }
  const v = S.variation;
  if (v.moves[v.idx] && v.moves[v.idx].uci === m.lan) { gotoVar(v.idx + 1); return; }
  v.moves = v.moves.slice(0, v.idx); v.fens = v.fens.slice(0, v.idx + 1);
  v.P = v.P.slice(0, v.idx + 1); v.cls = v.cls.slice(0, v.idx);
  v.moves.push(toMove(m)); v.fens.push(ch.fen());
  v.label = 'Variante libre';
  gotoVar(v.idx + 1);
}

// ---------------------------------------------------------------------------
// Réessayer
// ---------------------------------------------------------------------------
function startRetry(ply) {
  exitVariation(false);
  S.retry = { ply, tried: null, cls: null, ev: null, status: 'play' };
  updateBoard();
  renderPanel();
}
async function retryMove(from, to, promotion) {
  const R = S.retry;
  const m0 = S.parsed.moves[R.ply - 1];
  const ch = new Chess(m0.before);
  let m;
  try { m = toMove(ch.move({ from, to, promotion })); } catch { return; }
  R.tried = m; R.status = 'thinking'; R.cls = null;
  moveSound(m);
  updateBoard(moveAnim(m, false));
  renderPanel();
  const P = S.positions[R.ply - 1];
  let evAfter;
  const idx = P.lines.findIndex(l => sameMove(l.uci, m));
  if (idx >= 0) evAfter = lineEv(P.lines[idx]);
  else {
    const term = terminal(m.after);
    if (term) evAfter = term;
    else {
      const job = engine.analyse(m.after, { depth: 14, movetime: 2000, multipv: 1 });
      S.liveJob = job;
      const r = await job.promise;
      S.liveJob = null;
      if (S.retry !== R) return;
      evAfter = lineEv(r.lines[0]) || { cp: 0 };
    }
  }
  const q = quickClass(m, P, evAfter);
  R.cls = isBook(m.after) && q.loss < 5 ? 'book' : q.cls;
  R.ev = evAfter;
  R.status = q.loss < 2 || R.cls === 'best' ? 'ok' : 'ko';
  play(R.status === 'ok' ? 'good' : 'bad');
  updateBoard();
  renderPanel();
}
function retryBubble() {
  const R = S.retry;
  const m0 = S.parsed.moves[R.ply - 1];
  const who = colorName(m0.color);
  if (R.status === 'play') return coachRow(`<p class="big">À vous de jouer !</p><p>Trouvez un meilleur coup pour les ${who} que ${esc(sanFr(m0.san))}.</p>
    <div class="b-actions"><button class="btn dark small" data-act="solution">Voir la solution</button><button class="btn dark small" data-act="retry-cancel">Annuler</button></div>`, 'c-retry');
  if (R.status === 'thinking') return coachRow(`<p class="big">${esc(sanFr(R.tried.san))}…</p><p class="muted">Stockfish vérifie votre coup.</p>`, 'c-retry');
  const t = `${moveNo(R.ply, m0.color)} ${sanFr(R.tried.san)} ${CLS[R.cls].phrase}`;
  const head = `<div class="b-head">${clsIcon(R.cls, 24)}<strong style="color:${CLS[R.cls].color}">${esc(t)}</strong><span class="evchip">${esc(evalText(R.ev))}</span></div>`;
  if (R.status === 'ok') return coachRow(`${head}<p class="big">Bien joué !</p><p>C’est bien mieux que ${esc(sanFr(m0.san))}.</p>
    <div class="b-actions"><button class="btn green small" data-act="retry-cancel">Continuer</button></div>`, 'c-retry');
  return coachRow(`${head}<p>Pas tout à fait… il y a mieux. Réessayez !</p>
    <div class="b-actions"><button class="btn green small" data-act="retry">${ICON.retry} Réessayer</button><button class="btn dark small" data-act="solution">Voir la solution</button><button class="btn dark small" data-act="retry-cancel">Continuer</button></div>`, 'c-retry');
}

// ---------------------------------------------------------------------------
// Actions du panneau
// ---------------------------------------------------------------------------
panel.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'start-review') { S.mode = 'review'; goto(0, { sound: false }); return; }
  if (act === 'show-summary') { exitVariation(false); S.retry = null; S.mode = 'summary'; S.ply = S.parsed.moves.length; updateBoard(); renderPanel(); return; }
  if (act === 'goto') { exitVariation(false); goto(+b.dataset.ply); return; }
  if (act === 'key') { const t = findKey(+b.dataset.dir); if (t != null) goto(t); return; }
  if (act === 'reanalyse') { S.positions = new Array(S.parsed.moves.length + 1).fill(null); S.review = null; runAnalysis(); return; }
  if (act === 'sample') { openGame(SAMPLE); return; }
  if (act === 'var-exit') { exitVariation(true); return; }
  if (act === 'retry') { startRetry(S.retry ? S.retry.ply : S.ply); return; }
  if (act === 'retry-cancel') { S.retry = null; updateBoard(); renderPanel(); return; }
  if (act === 'solution') {
    const ply = S.retry ? S.retry.ply : S.ply;
    S.retry = null;
    const P = S.positions[ply - 1];
    startVariation(ply - 1, S.parsed.moves[ply - 1].before, P.lines[0].pv, 'Solution');
    return;
  }
  if (act === 'line') {
    const ex = S.explained;
    const l = b.dataset.kind === 'alt' ? ex.alt : ex.line;
    const fen = l.fromPly === 0 ? S.parsed.startFen : S.parsed.moves[l.fromPly - 1].after;
    startVariation(l.fromPly, fen, l.pv, l.label);
    return;
  }
  if (act === 'book-line') {
    const r = S.review.moves[S.ply - 1];
    const alts = bookMoves(r.move.before);
    const a = alts.find(x => x.san === b.dataset.san);
    if (!a) return;
    startVariation(S.ply - 1, r.move.before, [a.san, ...mainLineFrom(a.key, 7)], `Théorie : ${sanFr(a.san)}`, { isSan: true });
    return;
  }
  if (act === 'ask-claude') {
    const r = S.review.moves[S.ply - 1];
    const op = S.openingAt[S.ply];
    const text = claudePrompt({ game: S.game, parsed: S.parsed, r, positions: S.positions, userColor: S.game.userColor, opening: op ? trOpening(op) : null });
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* refusé */ }
    if (!ok) { showPrompt(text); return; }
    toastLink('Question copiée : ouvre Claude et colle-la (Cmd/Ctrl+V).', 'Ouvrir Claude', 'https://claude.ai/new');
  }
});

function toastLink(msg, label, href) {
  toast(msg, 6000);
  const t = document.getElementById('toast');
  const a = document.createElement('a');
  a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = label;
  t.append(' ', a);
}
function showPrompt(text) {
  const d = $('#promptDlg');
  $('#promptText').value = text;
  d.showModal();
  $('#promptText').select();
}
$('#promptDlg').addEventListener('click', e => { if (e.target.closest('[data-close]')) $('#promptDlg').close(); });

// ---------------------------------------------------------------------------
// PGN collé, réglages, installation, retour mobile
// ---------------------------------------------------------------------------
$('#pgnBtn').addEventListener('click', () => { $('#pgnDlg').showModal(); $('#pgnText').focus(); });
$('#pgnDlg').addEventListener('submit', e => {
  e.preventDefault();
  if (e.submitter?.value === 'cancel') { $('#pgnDlg').close(); return; }
  const pgn = $('#pgnText').value.trim();
  if (!pgn) return;
  try {
    const p = parsePgn(pgn);
    const g = gameFromPgn(pgn, p.headers);
    const u = S.user.toLowerCase();
    if (u && g.white.name.toLowerCase() === u) g.userColor = 'w';
    if (u && g.black.name.toLowerCase() === u) g.userColor = 'b';
    $('#pgnDlg').close();
    openGame(g);
  } catch { toast('PGN invalide : vérifie le texte collé.'); }
});

function applyTheme() {
  document.documentElement.dataset.board = S.settings.theme;
}
$('#settingsBtn').addEventListener('click', () => {
  const f = $('#settingsForm');
  f.level.value = S.settings.level;
  f.theme.value = S.settings.theme;
  f.cloud.checked = S.settings.cloud;
  f.arrows.checked = S.settings.arrows;
  f.sound.checked = S.settings.sound;
  $('#settingsDlg').showModal();
});
$('#settingsForm').addEventListener('change', () => {
  const f = $('#settingsForm');
  S.settings = { level: f.level.value, theme: f.theme.value, cloud: f.cloud.checked, arrows: f.arrows.checked, sound: f.sound.checked };
  store.set('settings', S.settings);
  setSound(S.settings.sound);
  applyTheme();
  if (S.parsed) { updateBoard(); if (S.review && S.mode === 'summary') renderPanel(); }
});
$('#settingsDlg').addEventListener('click', e => {
  if (e.target.closest('[data-close]')) $('#settingsDlg').close();
  if (e.target.closest('#clearBtn')) { stopScan(); clearAnalyses(); clearSummaries(); renderGameList(); toast('Analyses enregistrées effacées.'); }
});

let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installBtn').hidden = false; });
$('#installBtn').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice;
  installEvt = null;
  $('#installBtn').hidden = true;
});

$('#backBtn').addEventListener('click', () => { if (location.hash === '#partie') history.back(); else document.body.classList.remove('view-game'); });
window.addEventListener('popstate', () => { if (location.hash !== '#partie') document.body.classList.remove('view-game'); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// ---------------------------------------------------------------------------
const SAMPLE = {
  id: 'exemple-opera-1858', url: null, userColor: 'w', result: '1-0', termination: 'mat', timeClass: 'Exemple',
  endTime: Date.UTC(1858, 10, 2), accuracies: null,
  white: { name: 'Morphy', rating: null }, black: { name: 'Duc de Brunswick', rating: null },
  pgn: '[Event "Paris"]\n[White "Morphy"]\n[Black "Duc de Brunswick"]\n[Result "1-0"]\n\n1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0',
};

renderPanel();
updateBoard();
loadOpenings();
engine.init().then(() => { S.engineReady = true; if (S.parsed && !S.analysing) updateBoard(); }).catch(e => toast(e.message));
if (S.user) connect(S.user);
else setListMsg('Entre ton pseudo Chess.com pour voir tes parties.');
}
