// Rasterise les SVG cburnett (recolorés) en textures + masques de silhouette.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const SRC = path.join(__dirname, '../../img/pieces');
const OUT = path.join(__dirname, 'assets/pieces'); fs.mkdirSync(OUT, { recursive: true });
const N = 1024;
const pal = {
  w: { fill: '#fbf8f2', stroke: '#47413d', detail: '#47413d' },
  b: { fill: '#4a4458', stroke: '#221f29', detail: '#a69fb8' },
};
function recolor(svg, c) {
  svg = svg.replace('<svg ', `<svg fill="${c === 'w' ? '#000' : '#000'}" `);
  return svg
    .replace(/#ececec/gi, '__DETAIL__')
    .replace(/fill="#fff"/gi, `fill="${c === 'w' ? pal.w.fill : pal.b.detail}"`)
    .replace(/stroke="#fff"/gi, `stroke="${c === 'w' ? pal.w.fill : pal.b.detail}"`)
    .replace(/fill="#000"/gi, `fill="${c === 'w' ? pal.w.stroke : pal.b.fill}"`)
    .replace(/stroke="#000"/gi, `stroke="${pal[c].stroke}"`)
    .replace(/__DETAIL__/g, pal[c].detail);
}
function maskSvg(svg) {
  // tout en noir opaque, trait épaissi pour une silhouette un peu plus large
  svg = svg.replace('<svg ', '<svg fill="#000" ');
  return svg
    .replace(/fill="(?!none)[^"]*"/gi, 'fill="#000"')
    .replace(/stroke="(?!none)[^"]*"/gi, 'stroke="#000"')
    .replace(/stroke-width="[^"]*"/gi, 'stroke-width="2.6"')
    .replace(/<path(?![^>]*stroke=)/g, '<path stroke="#000" stroke-width="2.6"');
}
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  for (const c of ['w', 'b']) for (const t of ['P', 'N', 'B', 'R', 'Q', 'K']) {
    const raw = fs.readFileSync(path.join(SRC, `${c}${t}.svg`), 'utf8');
    const col = recolor(raw, c), msk = maskSvg(raw);
    const res = await p.evaluate(async ({ col, msk, N, edge }) => {
      const load = s => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = 'data:image/svg+xml;base64,' + btoa(s); });
      const fix = s => s.replace(/<svg /, `<svg width="${N}" height="${N}" `).replace(/ width="45" height="45"/, '');
      const [ic, im] = await Promise.all([load(fix(col)), load(fix(msk))]);
      const m = document.createElement('canvas'); m.width = m.height = N; const mx = m.getContext('2d'); mx.drawImage(im, 0, 0, N, N);
      const t = document.createElement('canvas'); t.width = t.height = N; const tx = t.getContext('2d');
      // fond = silhouette élargie couleur du contour, puis la pièce par-dessus
      tx.drawImage(m, 0, 0); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = edge; tx.fillRect(0, 0, N, N);
      tx.globalCompositeOperation = 'source-over'; tx.drawImage(ic, 0, 0, N, N);
      // léger dégradé d'ombrage (haut-gauche clair, bas-droite sombre)
      tx.globalCompositeOperation = 'source-atop';
      const g = tx.createLinearGradient(N * 0.2, N * 0.1, N * 0.8, N * 0.95);
      g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.16)');
      tx.fillStyle = g; tx.fillRect(0, 0, N, N);
      return { tex: t.toDataURL('image/png'), mask: m.toDataURL('image/png') };
    }, { col, msk, N, edge: pal[c].stroke });
    fs.writeFileSync(path.join(OUT, `${c}${t}.png`), Buffer.from(res.tex.split(',')[1], 'base64'));
    fs.writeFileSync(path.join(OUT, `${c}${t}_mask.png`), Buffer.from(res.mask.split(',')[1], 'base64'));
  }
  await b.close(); console.log('ok');
})();
