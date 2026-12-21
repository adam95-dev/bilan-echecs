// Sauvegarde sur l'appareil (IndexedDB) : analyses complètes, résumés des parties, joueurs suivis.
// Rien n'est envoyé en ligne. Export / import d'un fichier pour changer d'appareil.
import { store } from './store.js';

const NAME = 'bilan-echecs';
const VERSION = 1;
// analyses : { id, l (niveau), p (évaluations des positions), t }
// sums     : résumé d'une partie analysée (voir summaryOf dans app.js) ou ancien résumé { id, legacy: { b, g } }
// players  : { u (pseudo en minuscules), name, mine, fav, lastSeen, avatar, ratings, fullAt }
const STORES = { analyses: 'id', sums: 'id', players: 'u' };

let dbP = null;
function open() {
  if (!dbP) {
    dbP = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const [s, keyPath] of Object.entries(STORES)) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Base de données bloquée : ferme les autres onglets de l’appli.'));
    });
    dbP.catch(() => { dbP = null; });
  }
  return dbP;
}

const wrap = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
async function tx(storeName, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(storeName, mode);
    let out;
    Promise.resolve(fn(t.objectStore(storeName))).then(v => { out = v; }, reject);
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Écriture annulée (espace plein ?)'));
  });
}

export const db = {
  get: (s, key) => tx(s, 'readonly', os => wrap(os.get(key))),
  all: (s) => tx(s, 'readonly', os => wrap(os.getAll())),
  keys: (s) => tx(s, 'readonly', os => wrap(os.getAllKeys())),
  count: (s) => tx(s, 'readonly', os => wrap(os.count())),
  put: (s, v) => tx(s, 'readwrite', os => { os.put(v); }),
  putMany: (s, vs) => tx(s, 'readwrite', os => { for (const v of vs) os.put(v); }),
  del: (s, key) => tx(s, 'readwrite', os => { os.delete(key); }),
  clear: (s) => tx(s, 'readwrite', os => { os.clear(); }),
};

// ---- Caches en mémoire (lecture synchrone pour l'affichage) ----
export const mem = { sums: new Map(), analysed: new Set(), players: new Map() };

export async function initDb() {
  await migrateLocalStorage();
  const [sums, keys, players] = await Promise.all([db.all('sums'), db.keys('analyses'), db.all('players')]);
  mem.sums = new Map(sums.map(s => [s.id, s]));
  mem.analysed = new Set(keys);
  mem.players = new Map(players.map(p => [p.u, p]));
  // demande au navigateur de ne pas effacer les données (surtout utile sur iPhone)
  navigator.storage?.persist?.().catch(() => {});
}

export async function saveAnalysisDb(id, level, positions) {
  await db.put('analyses', { id, l: level, p: positions, t: Date.now() });
  mem.analysed.add(id);
}
export const loadAnalysisDb = id => db.get('analyses', id);

export async function saveSum(s) {
  mem.sums.set(s.id, s);
  await db.put('sums', s);
}

export async function savePlayer(p) {
  const cur = mem.players.get(p.u) || {};
  const next = { ...cur, ...p };
  mem.players.set(p.u, next);
  await db.put('players', next);
  return next;
}
export async function deletePlayer(u) {
  mem.players.delete(u);
  await db.del('players', u);
}

export async function clearAll() {
  await Promise.all(['analyses', 'sums'].map(s => db.clear(s)));
  mem.sums.clear(); mem.analysed.clear();
}

// ---- Ancien stockage (localStorage) : on reprend tout une fois ----
async function migrateLocalStorage() {
  if (store.get('migrated-idb', false)) return;
  const PRE = 'bilan:';
  const analyses = [];
  for (const x of store.get('idx', [])) {
    const a = store.get('a:' + x.id, null);
    if (a?.p) analyses.push({ id: x.id, l: a.l, p: a.p, t: x.t || Date.now() });
  }
  // anciens résumés (nombre de coups brillants / très bons du joueur) : gardés tels quels
  const old = store.get('sum', {});
  const sums = Object.entries(old).map(([id, s]) => ({ id, legacy: { b: s.b || 0, g: s.g || 0 }, v: s.v }));
  if (analyses.length) await db.putMany('analyses', analyses);
  if (sums.length) await db.putMany('sums', sums);
  const user = store.get('user', '');
  if (user) await db.put('players', { u: user.toLowerCase(), name: user, mine: true, fav: false, lastSeen: Date.now() });
  store.set('migrated-idb', true);
  // on libère l'ancien espace
  for (const x of store.get('idx', [])) store.del('a:' + x.id);
  store.del('idx'); store.del('sum');
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PRE + 'a:')) localStorage.removeItem(k); } catch { /* rien */ }
}

// ---- Export / import ----
const gz = typeof CompressionStream !== 'undefined';
export async function exportBlob() {
  const [analyses, sums, players] = await Promise.all([db.all('analyses'), db.all('sums'), db.all('players')]);
  const data = { app: 'bilan-echecs', format: 1, date: new Date().toISOString(), settings: store.get('settings', {}), players, sums, analyses };
  const json = new Blob([JSON.stringify(data)], { type: 'application/json' });
  if (!gz) return { blob: json, ext: 'json' };
  const blob = await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return { blob, ext: 'json.gz' };
}

export async function importFile(file) {
  let text;
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Ce navigateur ne sait pas ouvrir les fichiers compressés.');
    text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  } else text = await file.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Fichier illisible : ce n’est pas une sauvegarde de l’appli.'); }
  if (data?.app !== 'bilan-echecs') throw new Error('Ce fichier n’est pas une sauvegarde de Bilan d’échecs.');
  // fusion : on garde la version la plus récente de chaque élément
  const merge = async (s, items, newer) => {
    if (!Array.isArray(items) || !items.length) return 0;
    const cur = new Map((await db.all(s)).map(x => [x[STORES[s]], x]));
    const keep = items.filter(x => x && x[STORES[s]] != null && (!cur.has(x[STORES[s]]) || newer(x, cur.get(x[STORES[s]]))));
    if (keep.length) await db.putMany(s, keep);
    return keep.length;
  };
  const n = {
    analyses: await merge('analyses', data.analyses, (a, b) => (a.t || 0) > (b.t || 0)),
    sums: await merge('sums', data.sums, (a, b) => !!a.counts && (!b.counts || (a.t || 0) > (b.t || 0))),
    players: await merge('players', data.players, (a, b) => (a.lastSeen || 0) > (b.lastSeen || 0)),
  };
  await initDb();
  return n;
}

// Taille approximative occupée (Mo), si le navigateur le dit.
export async function usageMb() {
  try { const e = await navigator.storage.estimate(); return e.usage ? e.usage / 1048576 : null; } catch { return null; }
}
