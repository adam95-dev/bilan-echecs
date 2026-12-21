// Récupération des parties via l'API publique de Chess.com (aucun mot de passe nécessaire).
const API = 'https://api.chess.com/pub/player/';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    let r;
    try {
      r = await fetch(url, { headers: { Accept: 'application/json' } });
    } catch {
      throw new Error('Connexion à Chess.com impossible. Vérifie ta connexion internet.');
    }
    // Chess.com limite les requêtes simultanées : on patiente puis on réessaie
    if (r.status === 429 && attempt < 4) { await sleep(1200 * (attempt + 1)); continue; }
    if (r.status === 404) throw new Error('Joueur introuvable sur Chess.com. Vérifie le pseudo.');
    if (r.status === 429) throw new Error('Chess.com limite les requêtes : réessaie dans un instant.');
    if (!r.ok) throw new Error(`Chess.com a répondu avec une erreur (${r.status}).`);
    return r.json();
  }
}

export async function getProfile(user) {
  return getJson(API + encodeURIComponent(user.toLowerCase()));
}

// Classements : { last: { rapid, blitz, bullet, daily }, best: { rapid: { r, t }, … } }
// (dernière valeur connue et record, avec la date du record en secondes)
export async function getRatings(user) {
  const j = await getJson(API + encodeURIComponent(user.toLowerCase()) + '/stats');
  const last = {}, best = {};
  for (const k of ['rapid', 'blitz', 'bullet', 'daily']) {
    const s = j['chess_' + k];
    if (s?.last?.rating) last[k] = s.last.rating;
    if (s?.best?.rating) best[k] = { r: s.best.rating, t: s.best.date || 0 };
  }
  return { last, best };
}

// Liste des mois disponibles, du plus récent au plus ancien : [{y, m, url}]
export async function getArchives(user) {
  const j = await getJson(API + encodeURIComponent(user.toLowerCase()) + '/games/archives');
  return (j.archives || []).map(url => {
    const [y, m] = url.split('/').slice(-2).map(Number);
    return { y, m, url };
  }).reverse();
}

const TERM = {
  checkmated: 'mat', resigned: 'abandon', timeout: 'au temps', abandoned: 'partie abandonnée', lose: 'défaite',
  agreed: 'nulle par accord', repetition: 'nulle par répétition', stalemate: 'pat', insufficient: 'matériel insuffisant',
  '50move': 'règle des 50 coups', timevsinsufficient: 'temps contre matériel insuffisant', kingofthehill: 'roi au centre', threecheck: 'trois échecs',
};
const TC = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', daily: 'Quotidienne', classical: 'Classique' };

export function normalizeGame(g, user) {
  const u = user?.toLowerCase();
  const white = { name: g.white.username, rating: g.white.rating, result: g.white.result };
  const black = { name: g.black.username, rating: g.black.rating, result: g.black.result };
  const result = white.result === 'win' ? '1-0' : black.result === 'win' ? '0-1' : '1/2-1/2';
  const loser = white.result === 'win' ? black : black.result === 'win' ? white : white;
  const userColor = u && white.name.toLowerCase() === u ? 'w' : u && black.name.toLowerCase() === u ? 'b' : null;
  return {
    id: g.uuid || g.url,
    url: g.url,
    pgn: g.pgn,
    white, black, result, userColor,
    timeClass: TC[g.time_class] || g.time_class || '',
    tcKey: g.time_class || '',
    timeControl: g.time_control || '',
    eco: g.eco || '',
    ecoCode: (g.pgn?.match(/\[ECO "([A-E]\d\d)"\]/) || [])[1] || '',
    account: u || null,
    endTime: (g.end_time || 0) * 1000,
    termination: TERM[loser.result] || loser.result || '',
    accuracies: g.accuracies || null,
    rules: g.rules,
  };
}

// Un mois terminé ne change plus : on le garde en cache sur l'appareil (chargement instantané ensuite).
const MONTH_CACHE = 'chesscom-mois-v1';
const isPast = a => Date.now() > Date.UTC(a.y, a.m, 2); // a.m est 1-12 : Date.UTC(y, m, …) = mois suivant

async function monthJson(a) {
  const useCache = isPast(a) && typeof caches !== 'undefined';
  if (useCache) {
    try {
      const c = await caches.open(MONTH_CACHE);
      const hit = await c.match(a.url);
      if (hit) return await hit.json();
      const j = await getJson(a.url);
      c.put(a.url, new Response(JSON.stringify(j), { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
      return j;
    } catch (e) {
      if (e instanceof TypeError) return getJson(a.url); // Cache API indisponible
      throw e;
    }
  }
  return getJson(a.url);
}

const gamesOf = (j, user) => (j.games || [])
  .filter(g => g.rules === 'chess' && g.pgn)
  .map(g => normalizeGame(g, user));
const byDate = (a, b) => b.endTime - a.endTime;

// Parties d'un mois : a = { y, m, url }
export async function getMonthGames(a, user) {
  if (typeof a === 'string') { const [y, m] = a.split('/').slice(-2).map(Number); a = { y, m, url: a }; }
  return gamesOf(await monthJson(a), user).sort(byDate);
}

// Toutes les parties, mois par mois (du plus récent au plus ancien).
// onMonth(gamesDuMois, nbMoisChargés) est appelé à chaque mois reçu ; isCancelled() arrête le chargement.
export async function getAllGames(archives, user, { onMonth, isCancelled, concurrency = 2 } = {}) {
  const all = [];
  let next = 0, done = 0;
  const worker = async () => {
    while (next < archives.length) {
      if (isCancelled?.()) return;
      const a = archives[next++];
      const games = gamesOf(await monthJson(a), user);
      if (isCancelled?.()) return;
      all.push(...games);
      done++;
      onMonth?.(games, done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, archives.length) }, worker));
  return all.sort(byDate);
}

// Partie collée sous forme de PGN.
export function gameFromPgn(pgn, headers) {
  const res = headers.Result || '*';
  return {
    id: 'pgn-' + hashStr(pgn),
    url: null,
    pgn,
    white: { name: headers.White || 'Blancs', rating: +headers.WhiteElo || null },
    black: { name: headers.Black || 'Noirs', rating: +headers.BlackElo || null },
    result: res, userColor: null,
    timeClass: '', endTime: Date.now(), termination: headers.Termination || '', accuracies: null,
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
