// Application « Bilan » : analyse de parties Chess.com avec Stockfish.
import { Chess } from './chess.js';
import { $, esc, sanFr, evalText, evalShort, winPct, monthLabel, dateLabel, toast, colorName, PIECE } from './util.js';
import { CLS, SUMMARY_ORDER, NOTABLE, BAD, clsIcon, COACH_SVG } from './icons.js';
import { Engine } from './engine.js';
import { loadOpenings, nameAt, trOpening, bookMoves, mainLineFrom, isBook, knownOpening, warmOpenings } from './openings.js';
import { parsePgn, analysePositions, buildReview, playUci, quickClass, terminal, lineEv, sameMove, eloFromAccuracy, CLASSIF_VERSION } from './analysis.js';
import { explainMove, summaryText, lineText, claudePrompt, moveNo } from './explain.js';
import { getProfile, getArchives, getMonthGames, getAllGames, getRatings, gameFromPgn } from './chesscom.js';
import { Board } from './board.js';
import { EvalGraph } from './graph.js';
import { store } from './store.js';
import { initDb, mem, saveAnalysisDb, loadAnalysisDb, saveSum, savePlayer, clearAll } from './db.js';
import { summaryOf, accOfSum, brillOfSum, sumOk, SUM_VERSION } from './summary.js';
import { renderPlayersView, myAccounts } from './players.js';
import { renderStatsView } from './stats.js';
import { play, setSound } from './sound.js';

{
const LEVELS = {
  rapide: { depth: 11, movetime: 800, label: 'Rapide' },
  normale: { depth: 14, movetime: 1500, label: 'Normale' },
  approfondie: { depth: 18, movetime: 4000, label: 'Approfondie' },
};
const DEFAULTS = { level: 'approfondie', cloud: true, theme: 'green', sound: true, arrows: true };

const S = {
  settings: { ...DEFAULTS, ...store.get('settings', {}) },
  subject: null, profiles: {}, months: [], games: [], allGames: null,
  game: null, parsed: null, positions: null, review: null, openingAt: [],
  ply: 0, mode: 'summary', analysing: false, progress: 0, abort: null, engineReady: false,
  variation: null, retry: null, liveJob: null, explained: null,
};
// choix du 21/12/2026 : analyse toujours approfondie (on bascule une fois les anciens réglages)
if (!store.get('level-v2', false)) { S.settings.level = 'approfondie'; store.set('settings', S.settings); store.set('level-v2', true); }
setSound(S.settings.sound);
const level = () => LEVELS[S.settings.level] || LEVELS.approfondie;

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

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const byDate = (a, b) => b.endTime - a.endTime;
// une même partie peut apparaître dans deux comptes (partie entre mes deux comptes) : on la garde une fois
function dedupe(list) {
  const m = new Map();
  for (const g of list) if (!m.has(g.id)) m.set(g.id, g);
  return [...m.values()].sort(byDate);
}

// ---------------------------------------------------------------------------
// Onglets : Joueurs, Parties, Stats (+ Réglages)
// ---------------------------------------------------------------------------
const TABS = ['players', 'games', 'stats'];
function setTab(tab) {
  if (!TABS.includes(tab)) tab = 'games';
  document.body.dataset.tab = tab;
  store.set('tab', tab);
  for (const b of document.querySelectorAll('#tabs [data-tab]')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  if (tab === 'players') showPlayersView();
  if (tab === 'stats') showStatsView();
  if (tab !== 'games') window.scrollTo({ top: 0 });
}
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (b) setTab(b.dataset.tab);
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tabgo]');
  if (b) setTab(b.dataset.tabgo);
});

function showPlayersView() {
  renderPlayersView($('#playersView'), { current: S.subject?.key, onOpen: (key, tab) => openSubject(key, tab), onSearch: searchPlayer });
}

function showStatsView() {
  renderStatsView($('#statsView'), {
    subject: S.subject,
    names: S.subject ? S.subject.accounts.map(nameOf) : [],
    allGames: allGamesOf(S.subject),
    loading: !!S.scan?.loading,
    onLoadAll: () => fetchAllGames(S.subject).then(() => { if (document.body.dataset.tab === 'stats') showStatsView(); }).catch(e => toast(e.message)),
    onOpenGame: id => { const g = findGame(id); if (g) { setTab('games'); openGame(g); } },
    onOpen: key => openSubject(key, 'stats'),
  });
}
const findGame = id => S.games.find(g => g.id === id) || allGamesOf(S.subject)?.find(g => g.id === id);

// ---------------------------------------------------------------------------
// Joueur affiché : « moi » (mes comptes réunis) ou un autre joueur
// ---------------------------------------------------------------------------
const nameOf = u => mem.players.get(u)?.name || u;
const keyOf = s => (s ? s.key + ':' + s.accounts.join(',') : '');
const allGamesOf = s => (s && S.allGames?.key === keyOf(s) ? S.allGames.games : null);
function subjectFor(key) {
  if (key === 'me') {
    const acc = myAccounts().map(p => p.u);
    return acc.length ? { key, accounts: acc } : null;
  }
  return key && mem.players.has(key) ? { key, accounts: [key] } : null;
}

async function openSubject(key, tab = 'games') {
  const subj = subjectFor(key);
  if (!subj) { setTab('players'); return; }
  const same = keyOf(S.subject) === keyOf(subj) && S.months.length;
  if (!same) S.subject = subj;
  store.set('subject', key);
  setTab(tab);
  if (!same) await connect();
}

// Recherche depuis l'onglet Joueurs : on vérifie le pseudo avant de l'ajouter à l'historique.
async function searchPlayer(name, mine) {
  const typed = name.trim();
  const u = typed.toLowerCase();
  if (!u) return false;
  let profile;
  try { profile = await getProfile(u); } catch (e) { toast(e.message, 4000); return false; }
  const cur = mem.players.get(u);
  const cased = profile.url?.split('/').pop();
  await savePlayer({
    u, name: cased && cased.toLowerCase() === u ? cased : cur?.name || typed, avatar: profile.avatar || null,
    lastSeen: Date.now(), fav: cur?.fav || false, mine: !!(mine || cur?.mine),
  });
  await openSubject(mine || cur?.mine ? 'me' : u);
  return true;
}

$('#monthSel').addEventListener('change', () => {
  const v = $('#monthSel').value;
  S.period = v === 'all' ? 'all' : +v;
  store.set('period', v === 'all' ? 'all' : 'month');
  loadPeriod();
});

const PAGE = 60;
Object.assign(S, { period: 0, filter: 'all', account: null, shown: PAGE, loadToken: 0, scan: null, resumeScan: null });

async function connect() {
  const subj = S.subject;
  const token = ++S.loadToken;
  stopScan();
  S.resumeScan = null;
  Object.assign(S, { games: [], allGames: null, months: [], profiles: {}, account: null, filter: 'all', shown: PAGE });
  $('#gameList').innerHTML = '';
  $('#monthSel').innerHTML = '';
  renderSubjectHead(); renderFilters(); renderScanBar();
  setListMsg('Connexion à Chess.com…');
  try {
    const res = await Promise.all(subj.accounts.map(async u => {
      const [profile, archives] = await Promise.all([getProfile(u).catch(() => null), getArchives(u)]);
      return { u, profile, archives };
    }));
    if (token !== S.loadToken) return;
    const months = new Map();
    for (const r of res) {
      S.profiles[r.u] = r.profile;
      const cased = r.profile?.url?.split('/').pop();
      await savePlayer({ u: r.u, lastSeen: Date.now(), ...(r.profile ? { avatar: r.profile.avatar || null } : {}), ...(cased && cased.toLowerCase() === r.u ? { name: cased } : {}) });
      for (const a of r.archives) {
        const k = a.y * 100 + a.m;
        if (!months.has(k)) months.set(k, { y: a.y, m: a.m, parts: [] });
        months.get(k).parts.push({ u: r.u, a });
      }
    }
    S.months = [...months.entries()].sort((x, y) => y[0] - x[0]).map(x => x[1]);
    renderSubjectHead();
    updateRatings(subj);
    if (!S.months.length) { setListMsg('Aucune partie trouvée pour ce compte.'); renderScanBar(); return; }
    $('#monthSel').innerHTML = '<option value="all">Toutes les parties</option>' +
      S.months.map((mo, i) => `<option value="${i}">${esc(monthLabel(mo.y, mo.m))}</option>`).join('');
    S.period = store.get('period', 'month') === 'all' ? 'all' : 0;
    $('#monthSel').value = String(S.period);
    await loadPeriod();
    if (token === S.loadToken) maybeAutoScan();
  } catch (e) {
    if (token === S.loadToken) { setListMsg(e.message); renderScanBar(); }
  }
}

async function updateRatings(subj) {
  for (const u of subj.accounts) {
    try { const R = await getRatings(u); await savePlayer({ u, ratings: R.last, best: R.best }); } catch { /* pas grave */ }
  }
  if (S.subject === subj) renderSubjectHead();
  if (document.body.dataset.tab === 'players') showPlayersView();
}

// Toutes les parties du joueur affiché (tous ses comptes), mois par mois. Gardées en mémoire ensuite.
async function fetchAllGames(subj, { onProgress, isCancelled } = {}) {
  const have = allGamesOf(subj);
  if (have) return have;
  const total = S.months.reduce((n, mo) => n + mo.parts.length, 0);
  let done = 0;
  const acc = [];
  for (const u of subj.accounts) {
    const archives = S.months.flatMap(mo => mo.parts.filter(p => p.u === u).map(p => p.a));
    await getAllGames(archives, u, {
      isCancelled: () => isCancelled?.() || S.subject !== subj,
      onMonth: g => { acc.push(...g); done++; onProgress?.(acc, done, total); },
    });
    if (isCancelled?.() || S.subject !== subj) throw new DOMException('Chargement annulé', 'AbortError');
  }
  const games = dedupe(acc);
  S.allGames = { key: keyOf(subj), games };
  for (const u of subj.accounts) savePlayer({ u, total: games.filter(g => g.account === u).length }).catch(() => {});
  warmOps(games);
  return games;
}

// Ouvertures réellement jouées, calculées en tâche de fond (2 ms par partie, une seule fois)
function warmOps(games) {
  warmOpenings(games).then(fresh => {
    if (!fresh) return;
    if (document.body.dataset.tab === 'stats') showStatsView(); else renderGameListSoon();
  }).catch(() => {});
}

// Charge le mois choisi, ou toutes les parties (la liste se remplit au fur et à mesure).
async function loadPeriod() {
  const token = ++S.loadToken;
  S.games = [];
  S.shown = PAGE;
  $('#gameList').innerHTML = '';
  renderFilters(); renderScanBar();
  try {
    if (S.period === 'all') {
      setListMsg('Chargement de toutes les parties…');
      let last = 0;
      const games = await fetchAllGames(S.subject, {
        isCancelled: () => token !== S.loadToken,
        onProgress: (partial, done, total) => {
          setListMsg(`Chargement de toutes les parties… (${done} / ${total} mois)`);
          if (Date.now() - last > 400) { last = Date.now(); S.games = dedupe(partial); renderGameList({ loading: true, keepScroll: true }); }
        },
      });
      if (token !== S.loadToken) return;
      S.games = games;
    } else {
      const mo = S.months[S.period];
      if (!mo) return;
      setListMsg('Chargement des parties…');
      const lists = await Promise.all(mo.parts.map(p => getMonthGames(p.a, p.u)));
      if (token !== S.loadToken) return;
      S.games = dedupe(lists.flat());
    }
    renderGameList({ keepScroll: true });
    refreshSummaries(S.games);
    warmOps(S.games);
  } catch (e) {
    if (token === S.loadToken && e.name !== 'AbortError') setListMsg(e.message);
  }
}

function setListMsg(msg) { $('#listMsg').textContent = msg; $('#listMsg').hidden = !msg; }

function avatarHtml(u, cls = 'ava') {
  const p = mem.players.get(u);
  const name = p?.name || u || '?';
  return p?.avatar ? `<img src="${esc(p.avatar)}" alt="" class="${cls}">` : `<span class="${cls} ini">${esc(name[0].toUpperCase())}</span>`;
}
const RT = [['rapid', 'Rapide'], ['blitz', 'Blitz'], ['bullet', 'Bullet']];
const ratingsText = u => {
  const p = mem.players.get(u);
  return RT.filter(([k]) => p?.ratings?.[k]).map(([k, l]) => `${l} ${p.ratings[k]}${p.best?.[k]?.r > p.ratings[k] ? ` (record ${p.best[k].r})` : ''}`).join(' · ');
};

function renderSubjectHead() {
  const s = S.subject;
  if (!s) { $('#profile').innerHTML = ''; $('#listTitle').textContent = 'Parties'; return; }
  const several = s.accounts.length > 1;
  const title = s.key === 'me' && several ? 'Moi' : nameOf(s.accounts[0]);
  const sub = several ? s.accounts.map(nameOf).join(' + ') : ratingsText(s.accounts[0]) || (s.key === 'me' ? 'Mon compte Chess.com' : 'Joueur Chess.com');
  $('#profile').innerHTML = `<span class="avas">${s.accounts.map(u => avatarHtml(u)).join('')}</span>
    <div class="pf-txt"><strong>${esc(title)}</strong><span>${esc(sub)}</span></div>
    <button class="btn dark small" type="button" data-tabgo="players">Changer</button>`;
  $('#listTitle').textContent = s.key === 'me' ? 'Mes parties' : 'Ses parties';
}

// ---- Filtres ----
const resultOf = g => (g.result === '1/2-1/2' ? 'N' : ((g.result === '1-0') === (g.userColor !== 'b')) ? 'V' : 'D');
const sumOf = g => mem.sums.get(g.id);
const brillOf = g => brillOfSum(sumOf(g), g.userColor);
const blundersOf = g => { const s = sumOf(g); return s?.counts && g.userColor ? s.counts[g.userColor]?.blunder || 0 : 0; };
const FILTERS = [['all', 'Toutes'], ['brilliant', 'Brillants'], ['blunder', 'Gaffes'], ['V', 'Victoires'], ['D', 'Défaites'], ['N', 'Nulles']];
const matches = (g, f) => f === 'all' || (f === 'brilliant' ? brillOf(g) > 0 : f === 'blunder' ? blundersOf(g) > 0 : resultOf(g) === f);
const inAccount = g => !S.account || g.account === S.account;
const openingFamily = op => trOpening((op || '').split(':')[0]);

function renderFilters() {
  const el = $('#filters');
  if (!S.games.length) { el.hidden = true; return; }
  el.hidden = false;
  const games = S.games.filter(inAccount);
  let h = '';
  if (S.subject?.accounts.length > 1) {
    h += `<div class="facc">${[[null, 'Tous les comptes'], ...S.subject.accounts.map(u => [u, nameOf(u)])].map(([u, label]) =>
      `<button type="button" class="fchip acc${S.account === u ? ' on' : ''}" data-acc="${esc(u || '')}" aria-pressed="${S.account === u}">${esc(label)}</button>`).join('')}</div>`;
  }
  h += FILTERS.map(([k, label]) => {
    const n = k === 'all' ? games.length : games.filter(g => matches(g, k)).length;
    if (k === 'N' && !n) return '';
    const on = S.filter === k;
    return `<button type="button" class="fchip${on ? ' on' : ''}${k === 'brilliant' ? ' br' : ''}" data-f="${k}" aria-pressed="${on}">${k === 'brilliant' ? clsIcon('brilliant', 16) : ''}${label}<span class="n">${n}</span></button>`;
  }).join('');
  el.innerHTML = h;
}
$('#filters').addEventListener('click', e => {
  const a = e.target.closest('[data-acc]');
  if (a) { S.account = a.dataset.acc || null; S.shown = PAGE; renderGameList(); $('#gameList').scrollTop = 0; return; }
  const b = e.target.closest('[data-f]');
  if (!b) return;
  S.filter = b.dataset.f;
  S.shown = PAGE;
  renderGameList();
  $('#gameList').scrollTop = 0;
});

function gameItem(g) {
  const me = g.userColor;
  const opp = me === 'b' ? g.white : g.black;
  const res = resultOf(g);
  const s = sumOf(g);
  const full = sumOk(s) && s.counts;
  const nb = brillOf(g);
  const acc = full && me ? accOfSum(s, me) : null;
  const br = nb ? `<span class="g-br" title="${nb} coup${nb > 1 ? 's' : ''} brillant${nb > 1 ? 's' : ''}">${clsIcon('brilliant', 20)}${nb > 1 ? `<b>×${nb}</b>` : ''}</span>` : '';
  const waiting = !full && S.scan && !S.scan.loading;
  const right = acc != null ? `<span class="g-acc" title="Précision">${acc.toFixed(1)}</span>` : waiting ? '<span class="g-wait" title="En attente d’analyse">⏳</span>' : '';
  const cur = S.game?.id === g.id ? ' cur' : '';
  const several = S.subject?.accounts.length > 1 && !S.account;
  const op = full && s.op ? openingFamily(s.op) : knownOpening(g.id) ? trOpening(knownOpening(g.id)) : '';
  const meta = [g.timeClass, dateLabel(g.endTime), op || (waiting ? 'en attente d’analyse' : g.termination), several ? nameOf(g.account) : ''];
  return `<li><button class="game${cur}${waiting ? ' pending' : ''}" data-id="${esc(g.id)}">
      <span class="res ${res}" title="${res === 'V' ? 'Victoire' : res === 'D' ? 'Défaite' : 'Nulle'}">${res}</span>
      <span class="g-main"><span class="g-opp"><i class="dot ${me || 'w'}"></i>${esc(opp.name)} <em>(${esc(opp.rating ?? '?')})</em></span>
      <span class="g-meta">${esc(meta.filter(Boolean).join(' · '))}</span></span>${br}${right}</button></li>`;
}

let listTimer = 0;
function renderGameList({ loading = false, keepScroll = false } = {}) {
  renderFilters();
  renderScanBar();
  const ul = $('#gameList');
  const top = ul.scrollTop;
  const list = S.games.filter(g => inAccount(g) && matches(g, S.filter));
  if (!loading) {
    if (!S.games.length) setListMsg(S.period === 'all' ? 'Aucune partie trouvée.' : 'Aucune partie ce mois-ci.');
    else if (!list.length) setListMsg(S.filter === 'brilliant' || S.filter === 'blunder' ? 'Aucune pour l’instant parmi les parties analysées.' : 'Aucune partie pour ce filtre.');
    else setListMsg('');
  }
  let h = '', lastMonth = '';
  for (const g of list.slice(0, S.shown)) {
    if (S.period === 'all') {
      const d = new Date(g.endTime);
      const label = monthLabel(d.getFullYear(), d.getMonth() + 1);
      if (label !== lastMonth) { h += `<li class="mhead">${esc(label)}</li>`; lastMonth = label; }
    }
    h += gameItem(g);
  }
  if (list.length > S.shown) h += `<li><button type="button" class="btn dark more" data-more>Afficher plus (${plural(list.length - S.shown, 'autre', 'autres')})</button></li>`;
  ul.innerHTML = h;
  if (keepScroll) ul.scrollTop = top;
}
// pendant une analyse en série : pas plus d'un rafraîchissement de la liste par seconde
function renderGameListSoon() {
  if (listTimer) return;
  listTimer = setTimeout(() => { listTimer = 0; renderGameList({ keepScroll: true }); }, 1000);
}
$('#gameList').addEventListener('click', e => {
  if (e.target.closest('[data-more]')) { S.shown += 100; renderGameList({ keepScroll: true }); return; }
  const b = e.target.closest('.game');
  if (!b) return;
  const g = S.games.find(x => x.id === b.dataset.id);
  if (g) openGame(g);
});

// ---------------------------------------------------------------------------
// Analyse et sauvegarde d'une partie, analyse de toutes les parties
// ---------------------------------------------------------------------------
async function cachedPositions(g, parsed) {
  if (!mem.analysed.has(g.id)) return null;
  const c = await loadAnalysisDb(g.id).catch(() => null);
  return c?.p?.length === parsed.moves.length + 1 && c.p.every(Boolean) ? c.p : null;
}

async function recordSummary(game, parsed, positions, review) {
  if (!game?.url) return; // exemple ou PGN collé : pas dans les statistiques
  try { await saveSum(summaryOf(game, parsed, positions, review)); } catch { /* stockage indisponible */ }
}

// Analyse une partie (ou reprend l'analyse enregistrée) et met à jour son résumé. Renvoie true si Stockfish a tourné.
async function analyseAndSave(g, signal) {
  let parsed = null;
  try { parsed = parsePgn(g.pgn); } catch { /* PGN illisible */ }
  if (!parsed?.moves.length) { await saveSum({ id: g.id, v: CLASSIF_VERSION, sv: SUM_VERSION, t: Date.now(), empty: true }); return false; }
  let pos = await cachedPositions(g, parsed);
  const fresh = !pos;
  if (fresh) {
    const t0 = performance.now();
    pos = await analysePositions(parsed, engine, { depth: level().depth, movetime: level().movetime, useCloud: S.settings.cloud, signal });
    notePace(performance.now() - t0, pos.length);
    await saveAnalysisDb(g.id, S.settings.level, pos);
  }
  await recordSummary(g, parsed, pos, buildReview(parsed, pos));
  return fresh;
}

// Vitesse mesurée sur cet appareil (ms par position, par niveau) : sert à estimer le temps restant.
const pace = store.get('pace', {});
function notePace(ms, n) {
  if (n < 5) return;
  const cur = pace[S.settings.level];
  const v = ms / n;
  pace[S.settings.level] = cur ? cur * 0.7 + v * 0.3 : v;
  store.set('pace', pace);
}
const AVG_POS = 75; // positions par partie, en moyenne
function etaText(nGames) {
  const ms = pace[S.settings.level];
  if (!ms) return null;
  const min = Math.round(nGames * AVG_POS * ms / 60000);
  if (min < 1) return 'moins d’une minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return h >= 10 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`;
}

// Met à jour les résumés des parties déjà analysées (nouveau format, règles de classement changées) : sans Stockfish.
let refreshing = false;
async function refreshSummaries(games) {
  if (refreshing) return;
  refreshing = true;
  try {
    await loadOpenings();
    let changed = false;
    for (const g of games.filter(x => mem.analysed.has(x.id) && !sumOk(mem.sums.get(x.id)))) {
      try {
        const parsed = parsePgn(g.pgn);
        const pos = await cachedPositions(g, parsed);
        if (pos) { await recordSummary(g, parsed, pos, buildReview(parsed, pos)); changed = true; }
      } catch { /* partie illisible */ }
      await new Promise(r => setTimeout(r, 0));
    }
    if (changed) renderGameList({ keepScroll: true });
  } finally { refreshing = false; }
}

function renderScanBar() {
  const bar = $('#scanBar');
  const subj = S.subject;
  if (!subj || !S.months.length) { bar.hidden = true; return; }
  bar.hidden = false;
  const who = subj.key === 'me' ? 'tes' : 'ses';
  const sc = S.scan;
  if (sc) {
    if (sc.loading) {
      bar.innerHTML = `<div class="scan-head"><b>${sc.auto ? 'Nouvelles parties' : `Analyse de toutes ${who} parties`}</b></div>
        <p class="muted small">Chargement de la liste des parties… ${esc(sc.loadTxt || '')}</p>
        <div class="scan-foot"><span></span><button class="btn dark small" type="button" data-scan="stop">Annuler</button></div>`;
      return;
    }
    const pct = Math.round(sc.done / Math.max(1, sc.total) * 100);
    const eta = etaText(sc.total - sc.done);
    bar.innerHTML = `<div class="scan-head"><b>${sc.auto ? 'Analyse des nouvelles parties' : `Analyse de toutes ${who} parties`}</b><span>${sc.base + sc.done} / ${sc.base + sc.total}</span></div>
      <div class="progress"><div class="bar" style="width:${pct}%"></div></div>
      <div class="scan-foot"><span class="muted small">${eta ? `≈ ${esc(eta)} restantes` : 'Calcul du temps restant…'} · reprend où elle s’est arrêtée</span>
      <button class="btn dark small" type="button" data-scan="stop">Pause</button></div>`;
    return;
  }
  const all = allGamesOf(subj);
  const todo = (all || S.games).filter(g => !sumOk(sumOf(g))).length;
  const fullDone = subj.accounts.every(u => mem.players.get(u)?.fullAt);
  if (all && !todo) {
    bar.innerHTML = `<p class="scan-ok">✓ Les ${all.length} parties sont analysées${subj.key === 'me' ? ' : les nouvelles le seront toutes seules.' : '.'}</p>`;
    return;
  }
  if (!all && fullDone && subj.key === 'me' && !todo) { bar.hidden = true; return; }
  const doneN = all ? all.length - todo : null;
  const eta = all ? etaText(todo) : null;
  bar.innerHTML = `<div class="scan-head"><b>Analyse de toutes ${who} parties</b>${all ? `<span>${doneN} / ${all.length}</span>` : ''}</div>
    ${all && doneN ? `<div class="progress"><div class="bar" style="width:${Math.round(doneN / all.length * 100)}%"></div></div>` : ''}
    <p class="muted small">${all ? `${plural(todo, 'partie reste', 'parties restent')} à analyser${eta ? ` (≈ ${esc(eta)} sur cet appareil)` : ''}.` : `${todo ? `${plural(todo, 'partie de cette liste n’est', 'parties de cette liste ne sont')} pas encore analysée${todo > 1 ? 's' : ''}. ` : ''}`}
    Niveau ${esc(level().label.toLowerCase())}, des plus récentes aux plus anciennes. Ça tourne quand l’appli est ouverte ; pause quand tu veux.${subj.key === 'me' && !fullDone ? ' Ensuite, tes nouvelles parties seront analysées toutes seules.' : ''}</p>
    <div class="scan-foot"><span></span><button class="btn green small" type="button" data-scan="start">${doneN ? 'Reprendre l’analyse' : 'Tout analyser'}</button></div>`;
}
$('#scanBar').addEventListener('click', e => {
  const b = e.target.closest('[data-scan]');
  if (!b) return;
  if (b.dataset.scan === 'start') startScan();
  else { stopScan(); S.resumeScan = null; renderGameList({ keepScroll: true }); }
});

// Analyse en série. auto : nouvelles parties de mes comptes (après la première analyse complète).
async function startScan({ auto = false, games = null } = {}) {
  if (S.scan) return;
  const subj = S.subject;
  if (!subj) return;
  const sc = S.scan = { ctl: new AbortController(), done: 0, total: 0, base: 0, auto, subj, games, loading: !games };
  const live = () => S.scan === sc && !sc.ctl.signal.aborted;
  renderScanBar();
  try {
    const list = games || await fetchAllGames(subj, {
      isCancelled: () => !live(),
      onProgress: (_, d, t) => { sc.loadTxt = `(${d} / ${t} mois)`; renderScanBar(); },
    });
    if (!live()) return;
    sc.loading = false;
    if (!games && S.period === 'all') S.games = list;
    const todo = list.filter(g => !sumOk(sumOf(g)));
    sc.total = todo.length;
    sc.base = list.length - todo.length;
    renderGameList({ keepScroll: true });
    if (todo.length) {
      if (!S.engineReady) { await engine.init(); S.engineReady = true; }
      await loadOpenings();
    }
    for (const g of todo) {
      if (!live()) break;
      await analyseAndSave(g, sc.ctl.signal);
      sc.done++;
      if (S.scan === sc) { renderScanBar(); renderGameListSoon(); }
    }
    if (live()) {
      const now = Date.now();
      for (const u of subj.accounts) await savePlayer(auto ? { u, checkedAt: now } : { u, fullAt: mem.players.get(u)?.fullAt || now, checkedAt: now });
      if (sc.done) toast(auto ? `${plural(sc.done, 'nouvelle partie analysée', 'nouvelles parties analysées')}.` : `Analyse terminée : ${plural(sc.done, 'partie analysée', 'parties analysées')}.`, 4000);
    }
  } catch (e) {
    if (e.name !== 'AbortError') toast(e.message || String(e), 5000);
  } finally {
    if (S.scan === sc) S.scan = null;
    if (S.subject === subj) renderGameList({ keepScroll: true });
    if (document.body.dataset.tab === 'stats') showStatsView();
  }
}
function stopScan() {
  if (!S.scan) return false;
  S.scan.ctl.abort();
  S.scan = null;
  return true;
}
// Une partie ouverte a besoin de Stockfish : on met l'analyse en série en pause, puis on la reprend.
function pauseScanForGame() {
  if (!S.scan) return;
  S.resumeScan = { auto: S.scan.auto, games: S.scan.games, subj: S.scan.subj };
  stopScan();
  toast('Analyse de toutes les parties en pause le temps de celle-ci.', 3000);
}
function resumeScanIfPaused() {
  const r = S.resumeScan;
  S.resumeScan = null;
  if (r && r.subj === S.subject && !S.scan) startScan({ auto: r.auto, games: r.games });
}

// Mes comptes : une fois tout l'historique analysé (bouton), les nouvelles parties le sont toutes seules.
async function maybeAutoScan() {
  const subj = S.subject;
  if (!subj || subj.key !== 'me' || S.scan || S.analysing) return;
  const ps = subj.accounts.map(u => mem.players.get(u));
  if (!ps.every(p => p?.fullAt)) return;
  const since = new Date(Math.min(...ps.map(p => p.checkedAt || p.fullAt)));
  const k = since.getFullYear() * 100 + since.getMonth() + 1;
  try {
    const parts = S.months.filter(mo => mo.y * 100 + mo.m >= k).flatMap(mo => mo.parts);
    const games = dedupe((await Promise.all(parts.map(p => getMonthGames(p.a, p.u)))).flat());
    if (S.subject !== subj || S.scan || S.analysing) return;
    const todo = games.filter(g => !sumOk(sumOf(g)));
    if (todo.length) startScan({ auto: true, games: todo });
    else for (const u of subj.accounts) await savePlayer({ u, checkedAt: Date.now() });
  } catch { /* hors ligne : on réessaiera */ }
}

// ---------------------------------------------------------------------------
// Ouverture d'une partie et analyse
// ---------------------------------------------------------------------------
async function openGame(game) {
  stopAnalysis();
  cancelLive();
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
  if (S.game !== game) return;
  computeOpenings();
  updateBoard();
  renderPanel();
  const cached = await cachedPositions(game, parsed);
  if (S.game !== game) return;
  if (cached) {
    S.positions = cached;
    finishAnalysis(false);
  } else {
    pauseScanForGame();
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
    const lv = level();
    const t0 = performance.now(), had = (S.positions || []).filter(Boolean).length;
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
    notePace(performance.now() - t0, pos.length - had);
    S.positions = pos;
    S.analysing = false; S.abort = null;
    finishAnalysis(true);
  } catch (e) {
    if (S.abort !== ctl) return;
    S.analysing = false; S.abort = null;
    if (e.name !== 'AbortError') {
      panel.innerHTML = `<div class="card err"><h3>L’analyse a échoué</h3><p>${esc(e.message || e)}</p><button class="btn green" data-act="reanalyse">Réessayer</button></div>`;
      resumeScanIfPaused();
    }
  }
}
function stopAnalysis() {
  if (S.abort) { S.abort.abort(); S.abort = null; }
  S.analysing = false;
}

async function finishAnalysis(save) {
  const game = S.game, parsed = S.parsed, positions = S.positions;
  S.review = buildReview(parsed, positions);
  updateBoard();
  renderPanel();
  if (save) {
    try { await saveAnalysisDb(game.id, S.settings.level, positions); } catch (e) { toast('Analyse non enregistrée : ' + (e.message || e), 5000); }
  }
  if (save || !sumOk(mem.sums.get(game.id))) await recordSummary(game, parsed, positions, S.review);
  if (S.games.some(g => g.id === game.id)) renderGameList({ keepScroll: true });
  resumeScanIfPaused();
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
    const av = g && mem.players.get((p.name || '').toLowerCase())?.avatar;
    const ava = av ? `<img class="ava" src="${esc(av)}" alt="">` : `<span class="ava ini ${color}">${esc((p.name || '?')[0].toUpperCase())}</span>`;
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
  const elo = c => (R.elo[c] == null ? '–' : cc ? eloFromAccuracy(accVal(c), (c === 'w' ? g.white : g.black).rating) : R.elo[c]);
  const ava = c => {
    const p = c === 'w' ? g.white : g.black;
    const av = mem.players.get((p.name || '').toLowerCase())?.avatar;
    return av ? `<img class="ava" src="${esc(av)}" alt="">` : `<span class="ava ini ${c}">${esc((p.name || '?')[0].toUpperCase())}</span>`;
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
    const mine = new Set([...myAccounts().map(p => p.u), ...(S.subject?.accounts || [])]);
    if (mine.has(g.white.name.toLowerCase())) g.userColor = 'w';
    else if (mine.has(g.black.name.toLowerCase())) g.userColor = 'b';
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
  if (e.target.closest('#clearBtn')) {
    if (!confirm('Effacer toutes les analyses enregistrées sur cet appareil ? Pense à exporter une sauvegarde avant.')) return;
    stopScan(); S.resumeScan = null;
    clearAll().then(() => { renderGameList(); toast('Analyses enregistrées effacées.'); }).catch(err => toast(err.message || String(err)));
  }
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
(async () => {
  try { await initDb(); } catch (e) { toast('Stockage indisponible sur ce navigateur (navigation privée ?) : les analyses ne seront pas gardées.', 6000); }
  const key = store.get('subject', null);
  const start = subjectFor(key) ? key : subjectFor('me') ? 'me' : null;
  if (start) openSubject(start, store.get('tab', 'games') === 'stats' ? 'stats' : start === key ? store.get('tab', 'games') : 'games');
  else { setListMsg('Choisis un joueur dans l’onglet Joueurs.'); setTab('players'); }
})();
}
