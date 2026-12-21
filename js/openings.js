// Base d'ouvertures (lichess-org/chess-openings, domaine public) + traduction des noms.
import { hashKey, epdOf } from './hash.js';
import { Chess } from './chess.js';

let DB = null;
let loading = null;

export function loadOpenings() {
  if (!loading) {
    loading = fetch('data/openings.json')
      .then(r => r.json())
      .then(j => { DB = j; return j; })
      .catch(() => { DB = { names: [], pos: {} }; return DB; });
  }
  return loading;
}

const node = fen => (DB ? DB.pos[hashKey(epdOf(fen))] : null);

export const isBook = fen => !!node(fen);

// Nom (en anglais) de la position, ou null.
export function nameAt(fen) {
  const n = node(fen);
  return n && n[0] >= 0 ? DB.names[n[0]] : null;
}
// Famille d'ouverture (en anglais, « Caro-Kann Defense ») réellement jouée dans une partie : dernière
// position répertoriée des 30 premiers demi-coups. Le code ECO de Chess.com ne suffit pas : B07 couvre
// la Pirc comme la « Défense du lion », A00 une vingtaine d'ouvertures. Gardé par partie (les parties
// Chess.com ne changent pas) : environ 2 ms par partie à calculer.
const OP_KEY = 'bilan:op';
let OPS = null, opTimer = 0;
const opCache = () => {
  if (!OPS) { try { OPS = JSON.parse(localStorage.getItem(OP_KEY) || '{}'); } catch { OPS = {}; } }
  return OPS;
};
const saveOps = () => {
  clearTimeout(opTimer);
  opTimer = setTimeout(() => { try { localStorage.setItem(OP_KEY, JSON.stringify(OPS)); } catch { /* plein : tant pis */ } }, 1000);
};
function familyOfPgn(pgn) {
  const body = pgn.replace(/^\s*(\[[^\n]*\]\s*)+/, '').replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ');
  const sans = body.split(/\s+/).filter(t => t && !/^(1-0|0-1|1\/2-1\/2|\*|\$\d+)$/.test(t)).slice(0, 30);
  const ch = new Chess();
  let name = null, out = 0;
  for (const s of sans) {
    let mv = null;
    try { mv = ch.move(s); } catch { /* coup illisible */ }
    if (!mv) break;
    const n = node(ch.fen());
    if (!n) { if (++out >= 6) break; continue; }
    out = 0;
    if (n[0] >= 0) name = DB.names[n[0]];
  }
  return name ? name.split(':')[0] : '';
}
// Famille déjà connue (sans calcul), ou undefined
export const knownOpening = id => opCache()[id];
export function openingOf(game) {
  if (!DB || !game?.pgn) return null;
  const c = opCache();
  if (!(game.id in c)) { c[game.id] = familyOfPgn(game.pgn); saveOps(); }
  return c[game.id] || null;
}
// Calcule les ouvertures manquantes par petits paquets, sans bloquer l'affichage. Rend true si du neuf.
export async function warmOpenings(games, isCancelled) {
  await loadOpenings();
  const c = opCache();
  const todo = games.filter(g => g.pgn && !(g.id in c));
  for (let k = 0; k < todo.length; k += 40) {
    if (isCancelled?.()) return false;
    for (const g of todo.slice(k, k + 40)) openingOf(g);
    await new Promise(r => setTimeout(r));
  }
  return todo.length > 0;
}
export function ecoAt(fen) {
  const n = node(fen);
  return n && n[1] ? n[1] : null;
}

// Coups théoriques depuis une position : [{san, key, count, name}]
export function bookMoves(fen) {
  const n = node(fen);
  if (!n) return [];
  return n[2].map(([san, key, count]) => ({ san, key, count, name: firstName(key) }));
}
// nom de la première position nommée en suivant la ligne la plus jouée
function firstName(key, depth = 0) {
  const n = DB.pos[key];
  if (!n) return null;
  if (n[0] >= 0) return DB.names[n[0]];
  if (depth > 6 || !n[2].length) return null;
  return firstName(n[2][0][1], depth + 1);
}
// ligne principale (SAN) à partir d'une clé de position
export function mainLineFrom(key, max = 8) {
  const out = [];
  let n = DB.pos[key];
  while (n && n[2].length && out.length < max) {
    out.push(n[2][0][0]);
    n = DB.pos[n[2][0][1]];
  }
  return out;
}

// ---- Traduction française des noms d'ouvertures -------------------------
const FAMILIES = {
  'Scandinavian Defense': 'Défense scandinave', 'Sicilian Defense': 'Défense sicilienne', 'French Defense': 'Défense française',
  'Caro-Kann Defense': 'Défense Caro-Kann', 'Italian Game': 'Partie italienne', 'Ruy Lopez': 'Partie espagnole',
  "Queen's Gambit Declined": 'Gambit dame refusé', "Queen's Gambit Accepted": 'Gambit dame accepté', "Queen's Gambit": 'Gambit dame',
  "King's Indian Defense": 'Défense est-indienne', 'Nimzo-Indian Defense': 'Défense nimzo-indienne',
  "Queen's Indian Defense": 'Défense ouest-indienne', 'Bogo-Indian Defense': 'Défense bogo-indienne', 'Old Indian Defense': 'Défense vieille-indienne',
  'Indian Defense': 'Défense indienne', 'Grünfeld Defense': 'Défense Grünfeld', 'English Opening': 'Ouverture anglaise',
  'Réti Opening': 'Ouverture Réti', 'London System': 'Système de Londres', 'Pirc Defense': 'Défense Pirc', 'Alekhine Defense': 'Défense Alekhine',
  "Petrov's Defense": 'Défense Petrov', 'Russian Game': 'Défense russe', 'Philidor Defense': 'Défense Philidor', 'Scotch Game': 'Partie écossaise',
  'Vienna Game': 'Partie viennoise', "King's Gambit Accepted": 'Gambit du roi accepté', "King's Gambit Declined": 'Gambit du roi refusé', "King's Gambit": 'Gambit du roi',
  'Dutch Defense': 'Défense hollandaise', 'Slav Defense': 'Défense slave', 'Semi-Slav Defense': 'Défense semi-slave',
  'Benoni Defense': 'Défense Benoni', 'Modern Defense': 'Défense moderne', 'Owen Defense': 'Défense Owen', "Bishop's Opening": 'Ouverture du fou',
  'Four Knights Game': 'Partie des quatre cavaliers', 'Three Knights Opening': 'Partie des trois cavaliers', 'Two Knights Defense': 'Défense des deux cavaliers',
  'Evans Gambit': 'Gambit Evans', 'Center Game': 'Partie du centre', 'Danish Gambit': 'Gambit danois', 'Ponziani Opening': 'Ouverture Ponziani',
  "Queen's Pawn Game": 'Partie du pion dame', "King's Pawn Game": 'Partie du pion roi', "King's Pawn Opening": 'Ouverture du pion roi',
  'Catalan Opening': 'Ouverture catalane', 'Bird Opening': 'Ouverture Bird', 'Polish Opening': 'Ouverture polonaise',
  'Nimzo-Larsen Attack': 'Attaque Nimzo-Larsen', "King's Indian Attack": 'Attaque est-indienne', 'Trompowsky Attack': 'Attaque Trompowsky',
  'Benko Gambit': 'Gambit Benko', 'Budapest Defense': 'Gambit de Budapest', 'Elephant Gambit': "Gambit de l'éléphant", 'Latvian Gambit': 'Gambit letton',
  'Englund Gambit': 'Gambit Englund', 'Blackmar-Diemer Gambit': 'Gambit Blackmar-Diemer', 'Hungarian Opening': 'Ouverture hongroise',
  'Zukertort Opening': 'Ouverture Zukertort', 'Rat Defense': 'Défense du rat', 'St. George Defense': 'Défense Saint-Georges',
  'Nimzowitsch Defense': 'Défense Nimzowitsch', 'Grob Opening': 'Ouverture Grob', 'Hippopotamus Defense': 'Défense hippopotame',
  'Colle System': 'Système Colle', 'Torre Attack': 'Attaque Torre', 'Stonewall Attack': 'Attaque Stonewall', 'Tarrasch Defense': 'Défense Tarrasch',
  'Semi-Tarrasch Defense': 'Défense semi-Tarrasch', 'Chigorin Defense': 'Défense Tchigorine', 'Albin Countergambit': 'Contre-gambit Albin',
  'Rapport-Jobava System': 'Système Rapport-Jobava', 'Van Geet Opening': 'Ouverture Van Geet', "Van't Kruijs Opening": "Ouverture Van't Kruijs",
  'Mieses Opening': 'Ouverture Mieses', 'Saragossa Opening': 'Ouverture Saragosse', 'Ware Opening': 'Ouverture Ware', 'Clemenz Opening': 'Ouverture Clemenz',
  'Amar Opening': 'Ouverture Amar', 'Anderssen Opening': 'Ouverture Anderssen', 'Barnes Opening': 'Ouverture Barnes', 'Borg Defense': 'Défense Borg',
  'Robatsch Defense': 'Défense Robatsch', 'Czech Defense': 'Défense tchèque', 'Lion Defense': 'Défense du lion', 'Greek Gambit': 'Gambit grec',
  'Portuguese Opening': 'Ouverture portugaise', 'Center Counter Defense': 'Défense centre', 'Kangaroo Defense': 'Défense kangourou',
  'Englund': 'Englund', 'Blumenfeld Countergambit': 'Contre-gambit Blumenfeld', 'Neo-Grünfeld Defense': 'Défense néo-Grünfeld',
  'Giuoco Piano': 'Giuoco piano', "Queen's Gambit Invitation": 'invitation au gambit dame', 'Accelerated Dragon': 'dragon accéléré',
  'Najdorf Variation': 'variante Najdorf', 'Dragon Variation': 'variante du dragon', 'Exchange Variation': "variante d'échange",
  'Advance Variation': "variante d'avance", 'Winawer Variation': 'variante Winawer', 'Berlin Defense': 'défense berlinoise',
  'Morphy Defense': 'défense Morphy', 'Marshall Attack': 'attaque Marshall', 'Two Knights Attack': 'attaque des deux cavaliers', 'Fried Liver Attack': 'Attaque du foie frit', 'Pseudo-Benko': 'Pseudo-Benko',
};
const ADJ = {
  Classical: 'classique', Modern: 'moderne', Closed: 'fermée', Open: 'ouverte', Normal: 'normale', Exchange: "d'échange", Advance: "d'avance",
  Symmetrical: 'symétrique', Accelerated: 'accélérée', Delayed: 'retardée', Old: 'ancienne', New: 'nouvelle', Fianchetto: 'du fianchetto',
  Main: 'principale', Quiet: 'tranquille', Reversed: 'inversée', Hyperaccelerated: 'hyper-accélérée', Mainline: 'principale', Traditional: 'traditionnelle',
  Positional: 'positionnelle', Aggressive: 'agressive', Central: 'centrale', Fashionable: 'à la mode', Hedgehog: 'hérisson', Dragon: 'du dragon',
  'Two Knights': 'des deux cavaliers', 'Two Pawns': 'des deux pions', 'Four Pawns': 'des quatre pions', Scandinavian: 'scandinave',
  English: 'anglaise', French: 'française', Sicilian: 'sicilienne', Italian: 'italienne', Spanish: 'espagnole', Russian: 'russe', Dutch: 'hollandaise',
  Indian: 'indienne', Polish: 'polonaise', Hungarian: 'hongroise', Swiss: 'suisse', Austrian: 'autrichienne', Czech: 'tchèque', Greek: 'grecque', 'Four Knights': 'des quatre cavaliers', 'Three Knights': 'des trois cavaliers', Wing: "de l'aile",
};
const KIND = [
  ['Variation', 'variante', 'f'], ['Line', 'ligne', 'f'], ['Attack', 'attaque', 'f'], ['Gambit', 'gambit', 'm'], ['Countergambit', 'contre-gambit', 'm'],
  ['Counterattack', 'contre-attaque', 'f'], ['Defense', 'défense', 'f'], ['System', 'système', 'm'], ['Opening', 'ouverture', 'f'], ['Game', 'partie', 'f'],
  ['Formation', 'formation', 'f'], ['Trap', 'piège', 'm'], ['Setup', 'dispositif', 'm'],
];
const MASC = { classique: 'classique', moderne: 'moderne', fermée: 'fermé', ouverte: 'ouvert', normale: 'normal', accélérée: 'accéléré', retardée: 'retardé', ancienne: 'ancien', nouvelle: 'nouveau', principale: 'principal', tranquille: 'tranquille', inversée: 'inversé', centrale: 'central' };

function trPart(s, first) {
  s = s.trim();
  if (FAMILIES[s]) return FAMILIES[s];
  if (s === 'Main Line') return 'ligne principale';
  if (s === 'Accepted') return 'acceptée';
  if (s === 'Declined') return 'refusée';
  for (const [en, fr, g] of KIND) {
    if (s.endsWith(' ' + en)) {
      const head = s.slice(0, -en.length - 1);
      let adj = ADJ[head];
      if (adj && g === 'm') adj = MASC[adj] || adj;
      const word = first ? fr[0].toUpperCase() + fr.slice(1) : fr;
      return `${word} ${adj || head}`;
    }
  }
  return s;
}

export function trOpening(name) {
  if (!name) return '';
  const [fam, rest] = name.split(': ');
  let out = trPart(fam, true);
  if (rest) out += ' : ' + rest.split(', ').map(p => trPart(p, false)).join(', ');
  return out;
}
