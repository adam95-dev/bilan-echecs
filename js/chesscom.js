// Récupération des parties via l'API publique de Chess.com (aucun mot de passe nécessaire).
const API = 'https://api.chess.com/pub/player/';

async function getJson(url) {
  let r;
  try {
    r = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Connexion à Chess.com impossible. Vérifie ta connexion internet.');
  }
  if (r.status === 404) throw new Error('Joueur introuvable sur Chess.com. Vérifie le pseudo.');
  if (r.status === 429) throw new Error('Chess.com limite les requêtes : réessaie dans un instant.');
  if (!r.ok) throw new Error(`Chess.com a répondu avec une erreur (${r.status}).`);
  return r.json();
}

export async function getProfile(user) {
  return getJson(API + encodeURIComponent(user.toLowerCase()));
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
    endTime: (g.end_time || 0) * 1000,
    termination: TERM[loser.result] || loser.result || '',
    accuracies: g.accuracies || null,
    rules: g.rules,
  };
}

export async function getMonthGames(url, user) {
  const j = await getJson(url);
  return (j.games || [])
    .filter(g => g.rules === 'chess' && g.pgn)
    .map(g => normalizeGame(g, user))
    .sort((a, b) => b.endTime - a.endTime);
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
