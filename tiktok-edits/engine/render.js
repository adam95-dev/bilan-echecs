// Pilote Playwright : sert le dossier, rend les images demandées en JPEG.
// usage : node render.js <outDir> <start> <end> [step]   (indices d'images à 30 i/s)
//         node render.js <outDir> --times 0.5,2.2,...   ou   --frames 0,15,30,...
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = __dirname;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(ok => server.listen(0, ok));
  const port = server.address().port;
  const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
  let frames;
  if (process.argv[3] === '--times') frames = process.argv[4].split(',').map(Number).map(t => ({ t, name: `t${t.toFixed(2)}` }));
  else if (process.argv[3] === '--frames') frames = process.argv[4].split(',').map(Number).map(i => ({ t: i / 30, name: String(i).padStart(5, '0') }));
  else { const a = +process.argv[3], b = +process.argv[4], st = +(process.argv[5] || 1); frames = []; for (let i = a; i < b; i += st) frames.push({ t: i / 30, name: String(i).padStart(5, '0') }); }
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.goto(`http://localhost:${port}/index.html`);
  await page.waitForFunction('window.ready === true', null, { timeout: 180000 });
  const t0 = Date.now();
  for (const f of frames) {
    await page.evaluate(t => window.renderFrame(t), f.t);
    await page.screenshot({ path: path.join(out, f.name + '.jpg'), type: 'jpeg', quality: 93 });
  }
  console.log(`rendered ${frames.length} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  await browser.close(); server.close();
})();
