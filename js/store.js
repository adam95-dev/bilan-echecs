// Stockage local (préférences + analyses déjà faites).
const PRE = 'bilan:';
export const store = {
  get(k, d) { try { const v = localStorage.getItem(PRE + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(PRE + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(PRE + k); } catch { /* rien */ } },
};

const MAX = 150;
export function saveAnalysis(id, level, positions, acc) {
  let idx = store.get('idx', []).filter(x => x.id !== id);
  idx.unshift({ id, t: Date.now(), acc });
  for (const x of idx.splice(MAX)) store.del('a:' + x.id);
  let ok = store.set('a:' + id, { l: level, p: positions });
  while (!ok && idx.length > 1) { // quota dépassé : on libère les plus anciennes
    for (const x of idx.splice(Math.ceil(idx.length / 2))) store.del('a:' + x.id);
    ok = store.set('a:' + id, { l: level, p: positions });
  }
  store.set('idx', idx);
}
export const loadAnalysis = id => store.get('a:' + id, null);
export const analysedIndex = () => new Map(store.get('idx', []).map(x => [x.id, x]));
export function clearAnalyses() {
  for (const x of store.get('idx', [])) store.del('a:' + x.id);
  store.del('idx');
}

// Résumé léger de chaque partie analysée (nombre de coups brillants / très bons du joueur),
// gardé même quand l'analyse complète a été effacée pour faire de la place.
const SUM_MAX = 5000;
let sumCache = null;
export function summaries() {
  if (!sumCache) sumCache = store.get('sum', {});
  return sumCache;
}
export function saveSummary(id, s) {
  const all = summaries();
  delete all[id];
  all[id] = s;
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - SUM_MAX))) delete all[k];
  store.set('sum', all);
}
export function clearSummaries() { sumCache = {}; store.del('sum'); }
