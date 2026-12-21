// Service worker : l'appli fonctionne hors ligne (sauf le chargement des parties Chess.com).
const CACHE = 'bilan-v4';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/analysis.js', 'js/board.js', 'js/chess.js', 'js/chesscom.js', 'js/engine.js', 'js/explain.js',
  'js/graph.js', 'js/hash.js', 'js/icons.js', 'js/openings.js', 'js/sound.js', 'js/store.js', 'js/util.js',
  'js/db.js', 'js/summary.js', 'js/players.js', 'js/stats.js',
  'engine/stockfish-19-lite-single.js', 'engine/stockfish-19-lite-single.wasm', 'data/openings.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  ...['K', 'Q', 'R', 'B', 'N', 'P'].flatMap(p => [`img/pieces/w${p}.svg`, `img/pieces/b${p}.svg`]),
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('bilan-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // réseau d'abord (pour les mises à jour), cache si hors ligne
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
