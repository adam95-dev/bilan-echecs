// Édit d'échecs en 3D, rendu image par image (déterministe : renderFrame(t)).
// Tout ce qui change d'une vidéo à l'autre vient de timeline.json (généré par pipeline/plan.py).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const W = 1080, H = 1920;
const TL = await fetch('timeline.json').then(r => r.json());
const SHAPES = await fetch('assets/pieces/shapes.json').then(r => r.json());
const MOVES = TL.moves;
await Promise.all(['700 44px Mont', '800 40px Mont', '900 120px Mont', '400 100px Anton'].map(f => document.fonts.load(f)));
const BEAT = TL.beat;
const DUR = TL.duration;
const DEG = Math.PI / 180;
// textes de la vidéo, portrait et menace (optionnels)
{
  const T = TL.texts || {}; const set = (sel, v) => { const e = document.querySelector(sel); if (e && v != null) e.textContent = v; };
  (T.title || []).forEach((v, i) => set(`#title .l${i + 1}`, v));
  (T.header || []).forEach((v, i) => set(`#header .h${i + 1}`, v));
  ['res', 'who', 'nick'].forEach((k, i) => set(`#outro .${k}`, (T.outro || [])[i]));
  if (TL.threat) set('#threat .tx', TL.threat.caption); else document.getElementById('threat').remove();
  const img = document.getElementById('portrait');
  if (TL.portrait) { img.src = TL.portrait; await img.decode(); } else img.remove();
  document.getElementById('title').style.top = (TL.portrait ? 330 : 640) + 'px';
}
// réduit la police d'un texte trop large pour l'écran
function fitText(el, maxW = 1000) {
  if (!el) return; el.style.fontSize = ''; el.style.whiteSpace = 'nowrap';
  let size = parseFloat(getComputedStyle(el).fontSize);
  const width = () => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width; };
  while (width() > maxW && size > 20) { size *= 0.94; el.style.fontSize = size + 'px'; }
}
['#title .l1', '#title .l2', '#title .l3', '#header .h1', '#header .h2', '#outro .who', '#outro .nick', '#threat .pill'].forEach(q => fitText(document.querySelector(q)));
// point de vue (côté du héros) et moments clés, avec les valeurs de la vidéo Tal par défaut
const POV = TL.pov || 'w', PS = POV === 'b' ? -1 : 1, AZ0 = POV === 'b' ? 180 : 0;
const HERO_SIDE = TL.heroSide || 'w';
const FIRST_T = TL.firstMoveT ?? MOVES[0].t;
const INTRO_END = TL.introEnd ?? 1.55;
const OCAM = TL.outroCam || { sq: 'f7', off: [0.55, 0.62, -0.35], d: 4.6, el: 17, az: -34, roll: 3, fov: 44, drift: [-0.2, 5] };

// ---------------------------------------------------------------- utilitaires
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const eOutCubic = t => 1 - Math.pow(1 - clamp(t), 3);
const eInCubic = t => Math.pow(clamp(t), 3);
const eInOutCubic = t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const eOutBack = (t, s = 2.2) => { t = clamp(t); return 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2); };
const eInOutSine = t => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const sqPos = s => new THREE.Vector3(s.charCodeAt(0) - 97 - 3.5, 0, 3.5 - (s.charCodeAt(1) - 49));
// bruit 1D lisse déterministe (tremblements)
function vnoise(x, seed = 0) { const i = Math.floor(x), f = x - i; const h = n => { const s = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; }; const u = f * f * (3 - 2 * f); return lerp(h(i), h(i + 1), u); }

// ---------------------------------------------------------------- moteur
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(48, W / H, 0.1, 200);
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
scene.environmentIntensity = 0.28;

// ---------------------------------------------------------------- fond (fumée + étoiles), en espace écran
const bgScene = new THREE.Scene();
const bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const bgMat = new THREE.ShaderMaterial({
  depthWrite: false, depthTest: false,
  uniforms: { uTime: { value: 0 }, uOff: { value: new THREE.Vector2() }, uAspect: { value: W / H }, uGlow: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: `
    precision highp float; varying vec2 vUv; uniform float uTime, uAspect, uGlow; uniform vec2 uOff;
    float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
    float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<6;i++){ v+=a*noise(p); p=p*2.02+vec2(1.7,9.2); a*=.5; } return v; }
    void main(){
      vec2 p = (vUv-.5)*vec2(uAspect,1.)*2.4 + uOff;
      float t = uTime*.05;
      vec2 q = vec2(fbm(p+vec2(0.,t)), fbm(p+vec2(5.2,1.3)-t*.7));
      vec2 r = vec2(fbm(p+3.*q+vec2(1.7,9.2)+t*.4), fbm(p+3.*q+vec2(8.3,2.8)-t*.3));
      float s = fbm(p+2.2*r);
      float smoke = smoothstep(.38,.92,s);
      // volutes plus claires, striées vers le bas (comme de la fumée qui tombe)
      float streak = fbm(vec2(p.x*3.5 + r.x, p.y*.6 - t*2.));
      vec3 col = vec3(.020,.019,.026);
      col += smoke*vec3(.115,.112,.130);
      col += pow(streak,3.)*smoke*vec3(.10,.10,.11);
      // faisceau de lumière venant du haut
      float bx = vUv.x - .5 - (vUv.y-.5)*.22;
      float beam = exp(-bx*bx*9.)*smoothstep(.15,1.,vUv.y);
      col += beam*(.035+.09*smoke)*vec3(.95,.93,1.);
      col += uGlow*beam*vec3(.25,.06,.09);
      // étoiles / poussière lointaine
      vec2 g = vUv*vec2(70.*uAspect, 70.) + uOff*6.;
      vec2 id = floor(g), f = fract(g)-.5;
      float h = hash(id);
      vec2 o = vec2(hash(id+3.1), hash(id+7.7))-.5;
      float d = length(f-o*.7);
      float tw = .55+.45*sin(uTime*(1.5+h*3.)+h*40.);
      col += step(.86,h)*smoothstep(.09,.0,d)*tw*vec3(.85,.85,.95)*(h-.8)*4.;
      // vignette
      float v = length((vUv-.5)*vec2(1.,.82));
      col *= mix(1.1,.25,smoothstep(.2,.75,v));
      gl_FragColor = vec4(col,1.);
    }`,
});
bgScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat));

// ---------------------------------------------------------------- textures procédurales
function canvasTex(size, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); draw(x, size);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function woodGrain(x, x0, y0, w, h, base, grain, r, vertical, strength = 1) {
  x.save(); x.beginPath(); x.rect(x0, y0, w, h); x.clip();
  x.fillStyle = base; x.fillRect(x0, y0, w, h);
  const L = vertical ? h : w, S = vertical ? w : h;
  for (let i = 0; i < 70; i++) {
    const off = r() * S, amp = 2 + r() * 9, fr = 0.004 + r() * 0.012, ph = r() * 6.28;
    x.strokeStyle = grain.replace('A', (0.025 + r() * 0.09) * strength);
    x.lineWidth = 0.8 + r() * 3.5; x.beginPath();
    for (let s = 0; s <= L; s += 8) {
      const d = off + Math.sin(s * fr + ph) * amp + Math.sin(s * fr * 3.1 + ph * 2) * amp * .3;
      if (vertical) x.lineTo(x0 + d, y0 + s); else x.lineTo(x0 + s, y0 + d);
    }
    x.stroke();
  }
  for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(${r() < .5 ? '255,240,220' : '40,20,10'},${0.02 + r() * 0.04})`; x.fillRect(x0 + r() * w, y0 + r() * h, 1 + r() * 2, 1 + r() * 2); }
  x.restore();
}
const boardTex = canvasTex(2048, (x, N) => {
  const r = rng(7), q = N / 8;
  for (let f = 0; f < 8; f++) for (let k = 0; k < 8; k++) {
    const light = (f + k) % 2 === 0;
    woodGrain(x, f * q, k * q, q, q, light ? '#dcc196' : '#8c5c37', light ? 'rgba(150,100,55,A)' : 'rgba(55,30,15,A)', r, (f + k) % 2 === 0, light ? 0.7 : 1.1);
    // léger biseau entre les cases
    const g = x.createLinearGradient(f * q, k * q, f * q + q, k * q + q);
    g.addColorStop(0, 'rgba(255,255,255,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0.07)');
    x.fillStyle = g; x.fillRect(f * q, k * q, q, q);
  }
});
const BORDER = 8.9;
const borderTex = canvasTex(2048, (x, N) => {
  const r = rng(11);
  woodGrain(x, 0, 0, N, N, '#3a2416', 'rgba(10,5,2,A)', r, false, 1.4);
  const u = N / BORDER, m = (BORDER - 8) / 2 * u;
  x.strokeStyle = 'rgba(230,200,150,0.35)'; x.lineWidth = 4; x.strokeRect(m - 6, m - 6, N - 2 * m + 12, N - 2 * m + 12);
  x.fillStyle = 'rgba(236,214,176,0.82)'; x.font = '700 44px Mont'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (POV === 'b') { x.translate(N, N); x.rotate(Math.PI); }
  const files = POV === 'b' ? 'hgfedcba' : 'abcdefgh';
  for (let i = 0; i < 8; i++) {
    x.fillText(files[i], m + (i + .5) * u, N - m / 2);
    x.fillText(String(POV === 'b' ? i + 1 : 8 - i), m / 2, m + (i + .5) * u);
  }
});

// ---------------------------------------------------------------- échiquier
const board = new THREE.Group(); scene.add(board);
{
  const top = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshPhysicalMaterial({ map: boardTex, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.32, envMapIntensity: 0.7 }));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.002; top.receiveShadow = true; board.add(top);
  const bord = new THREE.Mesh(new THREE.PlaneGeometry(BORDER, BORDER), new THREE.MeshPhysicalMaterial({ map: borderTex, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.3 }));
  bord.rotation.x = -Math.PI / 2; bord.position.y = -0.001; bord.receiveShadow = true; board.add(bord);
  const frame = new THREE.Mesh(new RoundedBoxGeometry(BORDER + 0.06, 0.5, BORDER + 0.06, 4, 0.1), new THREE.MeshPhysicalMaterial({ color: 0x2a190f, roughness: 0.45, clearcoat: 0.5 }));
  frame.position.y = -0.26; frame.receiveShadow = true; board.add(frame);
}

// ---------------------------------------------------------------- lumières
const hemi = new THREE.HemisphereLight(0xcfd6ff, 0x2a1a10, 0.32); scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff1dc, 1.35);
key.position.set(-5 * PS, 11, 7 * PS); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.camera.left = -7; key.shadow.camera.right = 7; key.shadow.camera.top = 7; key.shadow.camera.bottom = -7;
key.shadow.camera.near = 1; key.shadow.camera.far = 30; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
scene.add(key); scene.add(key.target);
const rim = new THREE.DirectionalLight(0xb9c4ff, 0.45); rim.position.set(6 * PS, 6, -8 * PS); scene.add(rim);
// halos de lumière qui glissent sur l'échiquier (comme des projecteurs)
const spots = [0, 1].map(i => { const s = new THREE.SpotLight(i ? 0xffe2b8 : 0xfff3e0, 16, 30, 0.2, 0.9, 1.3); s.position.set(0, 10, 0); scene.add(s); scene.add(s.target); return s; });

// ---------------------------------------------------------------- pièces
const loader = new THREE.TextureLoader();
const loadTex = url => new Promise(ok => loader.load(url, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; ok(t); }));
const CODES = ['wP', 'wN', 'wB', 'wR', 'wQ', 'wK', 'bP', 'bN', 'bB', 'bR', 'bQ', 'bK'];
const TEX = {}; await Promise.all(CODES.map(async c => { TEX[c] = await loadTex(`assets/pieces/${c}.png`); }));
const DEPTH = 0.11, PSCALE = 1.12;
const EXT = { depth: DEPTH, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.01, bevelOffset: -0.004, bevelSegments: 3, curveSegments: 6 };
const toV2 = a => a.map(p => new THREE.Vector2(p[0], p[1]));
function pieceShapes(code) {
  return SHAPES[code].shapes.map(o => { const s = new THREE.Shape(toV2(o.outer)); o.holes.forEach(h => s.holes.push(new THREE.Path(toV2(h)))); return s; });
}
const GEO = {};
for (const c of CODES) {
  const g = new THREE.ExtrudeGeometry(pieceShapes(c), EXT);
  const [x0, y0, x1] = SHAPES[c].bbox; g.translate(-(x0 + x1) / 2, -y0 + 0.012, -DEPTH / 2);
  GEO[c] = g;
}
const SIDE = { w: 0xb8ae9e, b: 0x26222e };
function pieceMats(code) {
  return [
    new THREE.MeshStandardMaterial({ map: TEX[code], roughness: 0.48, metalness: 0, envMapIntensity: 0.55, emissive: 0x000000 }),
    new THREE.MeshStandardMaterial({ color: SIDE[code[0]], roughness: 0.42, metalness: 0, envMapIntensity: 0.7, emissive: 0x000000 }),
  ];
}
// position de départ
const pieces = []; const bySq = {};
{
  const rows = TL.startFen.split(' ')[0].split('/');
  rows.forEach((row, i) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) { f += +ch; continue; }
    const code = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase(); const sq = 'abcdefgh'[f] + (8 - i);
    const p = { id: pieces.length, code, start: sq, segs: [], capT: null, capMove: null };
    pieces.push(p); bySq[sq] = p; f++; } });
}
// trajectoires
for (const m of MOVES) {
  const p = bySq[m.frm]; const capSq = m.ep || m.to; const v = bySq[capSq];
  const gap = m.gapBefore * BEAT;
  m.dur = m.hero >= 0.8 ? Math.min(1.05, gap * 0.88) : Math.min(m.piece[1] === 'N' ? 0.42 : 0.36, gap * 0.8);
  m.t0 = m.t - m.dur;
  m.dist = sqPos(m.frm).distanceTo(sqPos(m.to));
  p.segs.push(m);
  if (v) { v.capT = m.t; v.capMove = m; m.victim = v; delete bySq[capSq]; }
  delete bySq[m.frm]; bySq[m.to] = p; m.mover = p;
  // roque : la tour bouge en même temps que le roi
  if (m.rook) {
    const r = bySq[m.rook[0]]; const rm = { ...m, frm: m.rook[0], to: m.rook[1], hero: 0, nag: null, captured: null, check: false, isRook: true };
    rm.dist = sqPos(rm.frm).distanceTo(sqPos(rm.to)); r.segs.push(rm); delete bySq[m.rook[0]]; bySq[m.rook[1]] = r;
  }
  // promotion : le pion disparaît à l'arrivée, la nouvelle pièce apparaît
  if (m.promo) {
    p.capT = m.t; const q = { id: pieces.length, code: m.promo, start: m.to, segs: [], capT: null, capMove: null, appearT: m.t };
    pieces.push(q); bySq[m.to] = q;
  }
}
for (const p of pieces) {
  p.pivot = new THREE.Group(); p.inner = new THREE.Group(); p.pivot.add(p.inner);
  p.mats = pieceMats(p.code);
  p.mesh = new THREE.Mesh(GEO[p.code], p.mats); p.mesh.castShadow = true; p.inner.add(p.mesh);
  scene.add(p.pivot);
}

// ---------------------------------------------------------------- éclats (capture) : cellules de Voronoï découpées dans la silhouette
function clipHalf(poly, a, b, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length];
    const dp = a * P[0] + b * P[1] - c, dq = a * Q[0] + b * Q[1] - c;
    if (dp <= 0) out.push(P);
    if ((dp <= 0) !== (dq <= 0)) { const t = dp / (dp - dq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
  }
  return out;
}
const polyArea = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
function makeShards(p, seed) {
  const r = rng(seed); const [x0, y0, x1, y1] = SHAPES[p.code].bbox; const outer = SHAPES[p.code].shapes[0].outer;
  const seeds = []; for (let i = 0; i < 16; i++) seeds.push([lerp(x0, x1, r()), lerp(y0, y1, r())]);
  const list = [];
  seeds.forEach((s, i) => {
    let poly = outer.slice();
    seeds.forEach((q, j) => { if (i !== j && poly.length) poly = clipHalf(poly, 2 * (q[0] - s[0]), 2 * (q[1] - s[1]), q[0] * q[0] + q[1] * q[1] - s[0] * s[0] - s[1] * s[1]); });
    if (poly.length < 3 || Math.abs(polyArea(poly)) < 0.002) return;
    if (polyArea(poly) < 0) poly.reverse();
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(toV2(poly)), { ...EXT, bevelThickness: 0.008, bevelSize: 0.005, bevelOffset: -0.002, bevelSegments: 1 });
    g.translate(-(x0 + x1) / 2, -y0 + 0.012, -DEPTH / 2);
    g.computeBoundingBox(); const c = new THREE.Vector3(); g.boundingBox.getCenter(c); g.translate(-c.x, -c.y, -c.z);
    const mesh = new THREE.Mesh(g, p.mats); mesh.castShadow = true; mesh.visible = false; scene.add(mesh);
    list.push({ mesh, local: c.multiplyScalar(PSCALE), v: null, w: null });
  });
  return list;
}

// ---------------------------------------------------------------- caméra : plans + ressort (pré-calculé)
const BASE = { tx: 0, ty: 0, tz: 0.45 * PS, d: 15.9, az: AZ0, el: 57, roll: 0, fov: 50 };
const heroes = MOVES.filter(m => m.hero >= 0.8);
heroes.forEach((m, i) => { m.side = i % 2 ? -1 : 1; });
const OUTRO_T = TL.outroT ?? MOVES[MOVES.length - 1].t + 0.42;
const TS = TL.tapeStop ?? MOVES[MOVES.length - 1].t + BEAT * 7; // arrêt de bande
function desired(t) {
  const o = { ...BASE };
  const swing = 11 * Math.sin(t * 2 * Math.PI / 13 + 0.9) + 4 * Math.sin(t * 2 * Math.PI / 5.3);
  o.az = AZ0 + swing;
  o.el = BASE.el + 4 * Math.sin(t * 2 * Math.PI / 9.5 + 1.3);
  o.roll = -0.32 * swing + 2.2 * Math.sin(t * 2 * Math.PI / 7.1);
  // suit légèrement l'action
  let cur = null; for (const m of MOVES) { if (m.t0 - 0.12 <= t) cur = m; }
  if (cur && t < cur.t + 1.4) {
    const d = sqPos(cur.to); const k = 0.22;
    o.tx = lerp(o.tx, d.x, k); o.tz = lerp(o.tz, d.z, k);
    if (cur.check) { const kp = sqPos(cur.king); o.tx = lerp(o.tx, kp.x, 0.3); o.tz = lerp(o.tz, kp.z, 0.3); o.d -= 2.2; }
    if (cur.captured) o.d -= 0.6;
  }
  // gros plans sur les coups clés
  for (const m of heroes) {
    const a = m.t0 - 0.45, b = m.t + (m.final ? 9 : 0.75);
    if (t < a || t > b) continue;
    const d = sqPos(m.to);
    o.tx = d.x * 0.85; o.tz = d.z * 0.85 + 0.3 * PS; o.ty = 0.45;
    o.d = 9.2 - 1.6 * m.hero; o.el = 41; o.az = AZ0 + 24 * m.side; o.roll = -6 * m.side; o.fov = 45;
  }
  if (t >= OUTRO_T) {
    const q = sqPos(OCAM.sq);
    o.tx = q.x + OCAM.off[0]; o.ty = OCAM.off[1]; o.tz = q.z + OCAM.off[2]; o.d = OCAM.d; o.el = OCAM.el; o.az = OCAM.az; o.roll = OCAM.roll; o.fov = OCAM.fov;
    if (t > OUTRO_T + 1.6) { const k = t - OUTRO_T - 1.6; o.d += OCAM.drift[0] * k; o.az += OCAM.drift[1] * k; }
  }
  return o;
}
const KEYS = ['tx', 'ty', 'tz', 'd', 'az', 'el', 'roll', 'fov'];
const CAM_HZ = 240, camTrack = [];
{
  let s = { tx: 0, ty: 0, tz: 0, d: 44, az: AZ0 - 150, el: 86, roll: -40, fov: 47 }; const v = {}; KEYS.forEach(k => v[k] = 0);
  const n = Math.ceil((DUR + 1) * CAM_HZ), dt = 1 / CAM_HZ;
  for (let i = 0; i <= n; i++) {
    const t = i * dt; camTrack.push({ ...s });
    const g = desired(t);
    const w = t < FIRST_T - 0.3 ? 3.1 : t > OUTRO_T ? 2.6 : 4.6;
    for (const k of KEYS) { const a = w * w * (g[k] - s[k]) - 2 * w * v[k]; v[k] += a * dt; s[k] += v[k] * dt; }
  }
}
function camAt(t) {
  const f = clamp(t, 0, DUR + 0.9) * CAM_HZ, i = Math.floor(f), u = f - i;
  const a = camTrack[i], b = camTrack[Math.min(i + 1, camTrack.length - 1)]; const o = {};
  for (const k of KEYS) o[k] = lerp(a[k], b[k], u); return o;
}
function applyCam(c, t) {
  // punch de zoom et secousses aux impacts
  let punch = 0, shake = 0;
  for (const m of MOVES) {
    const dt = t - m.t; if (dt < 0 || dt > 1) continue;
    const k = m.hero >= 0.8 ? 4.5 : m.captured || m.check ? 2.2 : 0.9;
    punch += k * Math.exp(-dt * 9);
    shake += (m.hero >= 0.8 ? 0.16 : m.captured ? 0.07 : m.check ? 0.06 : 0) * Math.exp(-dt * 11);
  }
  if (TL.pulses && t > FIRST_T - 0.05 && t < TS) {   // petites impulsions sur les pics de la musique
    let pk = -1; for (const p of TL.pulses) { if (p <= t) pk = p; else break; }
    if (pk >= 0) punch += 0.6 * Math.exp(-(t - pk) * 11);
  }
  const el = c.el * DEG, az = c.az * DEG;
  cam.position.set(c.tx + c.d * Math.cos(el) * Math.sin(az), c.ty + c.d * Math.sin(el), c.tz + c.d * Math.cos(el) * Math.cos(az));
  cam.position.x += shake * vnoise(t * 38, 1); cam.position.y += shake * vnoise(t * 38, 2);
  // léger mouvement « caméra à l'épaule »
  cam.position.x += 0.05 * vnoise(t * 0.9, 3); cam.position.y += 0.04 * vnoise(t * 0.8, 4);
  cam.up.set(0, 1, 0); cam.lookAt(c.tx, c.ty, c.tz); cam.rotateZ(c.roll * DEG);
  cam.fov = c.fov - punch; cam.updateProjectionMatrix();
  return { az, el };
}

// ---------------------------------------------------------------- surbrillances de cases
function quad(color, opts = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: opts.add ? THREE.AdditiveBlending : THREE.NormalBlending }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.006 + (opts.y || 0); m.renderOrder = 1; m.visible = false; scene.add(m); return m;
}
const COL = { last: 0xffc94a, brilliant: 0x1fc7bd, great: 0x5b8bd6, best: 0x96bc4b, check: 0xff2030, capW: 0xffb347, capB: 0xff3a4a };
const hlFrom = quad(COL.last), hlTo = quad(COL.last), hlKing = quad(COL.check, { y: 0.001 });
const hlNag = quad(COL.brilliant, { y: 0.0005 });
const hlPath = Array.from({ length: 8 }, () => quad(COL.check, { y: 0.0008 }));

// flèche de menace et case visée
const threat = TL.threat ? (() => {
  const a = sqPos(TL.threat.frm), b = sqPos(TL.threat.to), d = b.clone().sub(a); const len = d.length(); d.normalize();
  const L = len + 0.05, w = 0.11, hw = 0.3, hl = 0.36, y0 = 0.32;
  const sh = new THREE.Shape();
  sh.moveTo(-w, y0); sh.lineTo(w, y0); sh.lineTo(w, L - hl); sh.lineTo(hw, L - hl); sh.lineTo(0, L); sh.lineTo(-hw, L - hl); sh.lineTo(-w, L - hl); sh.closePath();
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a3a).multiplyScalar(1.4), transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat); mesh.rotation.x = -Math.PI / 2;
  const g = new THREE.Group(); g.add(mesh); g.position.copy(a).setY(0.03); g.rotation.y = Math.atan2(-d.x, -d.z); g.visible = false; mesh.renderOrder = 12; scene.add(g);
  const target = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xff2030, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  target.rotation.x = -Math.PI / 2; target.position.copy(b).setY(0.0085); target.visible = false; scene.add(target);
  return { g, mesh, mat, target, t0: TL.threat.t };
})() : null;

// textures d'effets
const ringTex = canvasTex(256, (x, N) => { const g = x.createRadialGradient(N / 2, N / 2, N * 0.30, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.72, 'rgba(255,255,255,0.9)'); g.addColorStop(0.82, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, N, N); }, false);
const glowTex = canvasTex(256, (x, N) => { const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, N, N); }, false);
function badgeTex(kind) {
  return canvasTex(256, (x, N) => {
    const col = { brilliant: '#1fbfb4', great: '#5b8bd6', best: '#7fb045' }[kind];
    x.shadowColor = 'rgba(0,0,0,0.45)'; x.shadowBlur = 14; x.shadowOffsetY = 6;
    x.fillStyle = col; x.beginPath(); x.arc(N / 2, N / 2, N * 0.40, 0, Math.PI * 2); x.fill();
    x.shadowColor = 'transparent'; x.lineWidth = 10; x.strokeStyle = 'rgba(255,255,255,0.9)'; x.stroke();
    x.fillStyle = '#fff'; x.font = '900 120px Mont'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(kind === 'brilliant' ? '!!' : kind === 'great' ? '!' : '★', N / 2 + 2, N / 2 + 8);
  });
}
const BADGE = { brilliant: badgeTex('brilliant'), great: badgeTex('great'), best: badgeTex('best') };

// ---------------------------------------------------------------- effets (pré-calculés, évalués à chaque image)
const FX = [];
const tmpV = new THREE.Vector3();
function addRing(t0, pos, color, size, life, add = true) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex, color, transparent: true, depthWrite: false, toneMapped: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
  m.rotation.x = -Math.PI / 2; m.position.copy(pos).setY(0.02); m.visible = false; m.renderOrder = 2; scene.add(m);
  FX.push({ t0, life, update(t) { const u = (t - t0) / life; m.visible = u >= 0 && u < 1; if (!m.visible) return; const s = lerp(0.35, size, eOutCubic(u)); m.scale.set(s, s, 1); m.material.opacity = (1 - u) * (1 - u); } });
}
function addGlow(t0, pos, color, size, life, y = 0.5) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  s.position.copy(pos).setY(y); s.visible = false; s.renderOrder = 5; scene.add(s);
  FX.push({ update(t) { const u = (t - t0) / life; s.visible = u >= 0 && u < 1; if (!s.visible) return; const k = lerp(size * 0.4, size, eOutCubic(u)); s.scale.set(k, k, 1); s.material.opacity = Math.pow(1 - u, 2); } });
}
function addSparks(t0, pos, color, n, speed, life, seed, up = 3.5) {
  const r = rng(seed); const g = new THREE.BufferGeometry(); const P = new Float32Array(n * 3), C = new Float32Array(n * 3);
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  const vel = [], lifeK = [], c0 = new THREE.Color(color);
  for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, e = r() * 0.9 + 0.1, sp = speed * (0.35 + r() * 0.9); vel.push([Math.cos(a) * sp * Math.cos(e), up * (0.4 + r()) * e + 0.5, Math.sin(a) * sp * Math.cos(e)]); lifeK.push(0.5 + r() * 0.5); }
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.075, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  pts.visible = false; pts.renderOrder = 4; pts.frustumCulled = false; scene.add(pts);
  FX.push({ update(t) { const dt = t - t0; pts.visible = dt >= 0 && dt < life; if (!pts.visible) return;
    for (let i = 0; i < n; i++) { const v = vel[i]; const l = clamp(1 - dt / (life * lifeK[i]));
      P[i * 3] = pos.x + v[0] * dt; P[i * 3 + 1] = Math.max(0.02, pos.y + v[1] * dt - 5.5 * dt * dt); P[i * 3 + 2] = pos.z + v[2] * dt;
      const b = 2.2 * l * l; C[i * 3] = c0.r * b; C[i * 3 + 1] = c0.g * b; C[i * 3 + 2] = c0.b * b; }
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; } });
}
function addBadge(t0, t1, sq, kind) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: BADGE[kind], transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  s.renderOrder = 10; s.visible = false; scene.add(s); const p = sqPos(sq);
  FX.push({ update(t) { const u = t - t0; s.visible = u >= 0 && t < t1; if (!s.visible) return;
    const k = 0.62 * eOutBack(u / 0.32) * (1 - smooth((t - (t1 - 0.25)) / 0.25));
    s.scale.set(k, k, 1); s.position.set(p.x + 0.42, 1.12 + 0.04 * Math.sin(u * 5), p.z - 0.1); } });
}
// éclats : simulés pas à pas depuis l'instant de capture
const shardEvents = [];
function addShards(m, seed) {
  const v = m.victim; const list = makeShards(v, seed); const r = rng(seed + 99);
  const ev = { t0: m.t, list, init: false, m, v, r };
  shardEvents.push(ev);
  FX.push({ update(t) {
    const dt = t - ev.t0; const on = dt >= 0 && dt < 1.25;
    for (const s of list) s.mesh.visible = on;
    if (!on) return;
    if (!ev.init) initShards(ev);
    const steps = Math.round(dt * 240), h = 1 / 240;
    for (const s of list) {
      const p = s.p0.clone(), vel = s.v0.clone(), q = s.q0.clone(), w = s.w0.clone();
      for (let i = 0; i < steps; i++) {
        vel.y -= 13 * h; p.addScaledVector(vel, h);
        if (p.y < 0.05 && vel.y < 0) { p.y = 0.05; vel.y *= -0.32; vel.x *= 0.62; vel.z *= 0.62; w.multiplyScalar(0.6); }
        const ang = w.length() * h; if (ang > 0) q.premultiply(new THREE.Quaternion().setFromAxisAngle(tmpV.copy(w).normalize(), ang));
      }
      s.mesh.position.copy(p); s.mesh.quaternion.copy(q);
      const k = PSCALE * (1 - eInCubic((dt - 0.55) / 0.65)); s.mesh.scale.setScalar(Math.max(0.0001, k));
    }
  } });
}
function initShards(ev) {
  // orientation de la pièce capturée au moment de l'impact
  const c = camAt(ev.t0); const az = c.az * DEG, lean = leanFor(c.el);
  const base = new THREE.Object3D(); base.position.copy(sqPos(ev.m.ep || ev.m.to)); base.rotation.set(0, az, 0);
  const inner = new THREE.Object3D(); inner.rotation.set(-lean, 0, 0); base.add(inner); base.updateMatrixWorld(true);
  const dir = sqPos(ev.m.to).sub(sqPos(ev.m.frm)).setY(0).normalize();
  const center = new THREE.Vector3(0, 0.45, 0).applyMatrix4(inner.matrixWorld);
  for (const s of ev.list) {
    const r = ev.r;
    s.p0 = s.local.clone().applyMatrix4(inner.matrixWorld);
    s.q0 = new THREE.Quaternion().setFromRotationMatrix(inner.matrixWorld);
    const out = s.p0.clone().sub(center); out.y *= 0.5; out.normalize();
    s.v0 = out.multiplyScalar(0.9 + r() * 1.4).addScaledVector(dir, 0.9 + r() * 1.0).add(new THREE.Vector3((r() - .5) * 0.8, 2.0 + r() * 2.0, (r() - .5) * 0.8));
    s.w0 = new THREE.Vector3((r() - .5) * 18, (r() - .5) * 18, (r() - .5) * 18);
  }
  ev.init = true;
}

// ---------------------------------------------------------------- vitrine des sacrifices (HUD 3D)
const hudScene = new THREE.Scene();
const hudCam = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
hudScene.environment = envTex; hudScene.environmentIntensity = 0.6;
hudScene.add(new THREE.HemisphereLight(0xdfe3ff, 0x30202a, 0.9));
const hudKey = new THREE.DirectionalLight(0xfff0e0, 2.6); hudKey.position.set(-3, 4, 6); hudScene.add(hudKey);
const tray = [];
const sacrifices = MOVES.filter(m => m.victim && m.victim.code[0] === HERO_SIDE && m.victim.code[1] !== 'P');
sacrifices.forEach((m, i) => {
  const g = new THREE.Group();
  const mats = pieceMats(m.victim.code);
  const mesh = new THREE.Mesh(GEO[m.victim.code], mats);
  const glow = new THREE.Mesh(GEO[m.victim.code], new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a4a).multiplyScalar(2.2), side: THREE.BackSide, toneMapped: false }));
  glow.scale.setScalar(1.07); glow.position.set(0, -0.01, -0.02);
  g.add(glow); g.add(mesh); g.visible = false; hudScene.add(g);
  tray.push({ g, mesh, glow, m, i });
});

// ---------------------------------------------------------------- poussières et halos
const dust = (() => {
  const n = 420, r = rng(5); const P = new Float32Array(n * 3), base = [];
  for (let i = 0; i < n; i++) base.push([(r() - .5) * 16, r() * 7, (r() - .5) * 16, (r() - .5) * .25, (r() - .2) * .12, (r() - .5) * .25]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.045, map: glowTex, color: 0xe8e6ff, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  pts.frustumCulled = false; scene.add(pts);
  return { update(t) { for (let i = 0; i < n; i++) { const b = base[i];
    P[i * 3] = ((b[0] + b[3] * t + 8) % 16 + 16) % 16 - 8; P[i * 3 + 1] = ((b[1] + b[4] * t) % 7 + 7) % 7; P[i * 3 + 2] = ((b[2] + b[5] * t + 8) % 16 + 16) % 16 - 8; }
    g.attributes.position.needsUpdate = true; } };
})();

// ---------------------------------------------------------------- planification des effets par coup
let seed = 100;
for (const m of MOVES) {
  const to = sqPos(m.to);
  const hero = m.hero >= 0.8;
  addRing(m.t, to, hero ? COL[m.nag] || 0xffffff : m.check ? COL.check : 0xfff2d6, hero ? 3.2 : m.captured ? 1.9 : 1.35, hero ? 0.6 : 0.4);
  if (m.captured) {
    addShards(m, seed++);
    const col = m.white ? COL.capW : COL.capB;
    addSparks(m.t, to.clone().setY(0.4), col, hero ? 90 : 55, hero ? 4 : 3, 0.7, seed++);
    addGlow(m.t, to, col, hero ? 4.5 : 3, 0.35);
  }
  if (m.check) {
    const k = sqPos(m.king);
    addSparks(m.t, k.clone().setY(0.35), COL.check, 60, 2.2, 0.8, seed++, 2.5);
    addGlow(m.t, k, COL.check, 3.4, 0.5);
  }
  if (hero) {
    addRing(m.t + 0.08, to, COL[m.nag], 5.0, 0.9);
    addGlow(m.t, to, COL[m.nag], 6, 0.6, 0.8);
    addSparks(m.t, to.clone().setY(0.5), COL[m.nag], 110, 4.5, 1.0, seed++, 5);
  }
  if (m.nag) {
    const next = MOVES[MOVES.indexOf(m) + 1];
    addBadge(m.t + 0.02, m.final ? (TL.threat ? TL.threat.t + 0.1 : Math.max(m.t + 0.95, OUTRO_T + 0.1)) : (next ? next.t + 0.25 : m.t + 1.5), m.to, m.nag);
  }
}

// ---------------------------------------------------------------- post-production
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(1); composer.setSize(W, H);
const bgPass = new RenderPass(bgScene, bgCam);
const mainPass = new RenderPass(scene, cam); mainPass.clear = false; mainPass.clearDepth = true;
const hudPass = new RenderPass(hudScene, hudCam); hudPass.clear = false; hudPass.clearDepth = true;
const bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.32, 0.5, 0.97);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFlash: { value: 0 }, uRed: { value: 0 }, uTeal: { value: 0 }, uCA: { value: 0 }, uFade: { value: 0 }, uSat: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uFlash, uRed, uTeal, uCA, uFade, uSat; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 c = vUv-.5; float r2 = dot(c,c);
      vec2 off = c*(.0025+uCA)*(.6+r2*3.);
      vec3 col = vec3(texture2D(tDiffuse, vUv+off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-off).b);
      float l = dot(col, vec3(.299,.587,.114));
      col = mix(vec3(l), col, uSat*1.06);
      col = (col-.5)*1.05+.5;
      col *= vec3(1.0,.985,1.02);
      float v = smoothstep(.95,.25,length(c*vec2(1.05,.78)));
      col *= mix(.5,1.,v);
      float edge = smoothstep(.22,.8,length(c*vec2(1.6,.95)));
      col += uRed*edge*vec3(.95,.06,.1);
      col += uTeal*edge*vec3(.05,.75,.7);
      col = mix(col, vec3(1.,.98,.96), uFlash);
      col += (hash(vUv*vec2(1080.,1920.)+fract(uTime*7.)*100.)-.5)*.045;
      col *= 1.-uFade;
      gl_FragColor = vec4(col,1.);
    }`,
});
composer.addPass(bgPass); composer.addPass(mainPass); composer.addPass(hudPass); composer.addPass(bloom); composer.addPass(new OutputPass()); composer.addPass(grade);

// ---------------------------------------------------------------- UI (DOM)
const $ = s => document.querySelector(s);
const ui = { title: $('#title'), header: $('#header'), trayLabel: $('#traylabel'), move: $('#move'), hero: $('#hero'), outro: $('#outro'), portrait: $('#portrait'), threat: $('#threat') };
const tl1 = $('#title .l1'), tl2 = $('#title .l2'), tl3 = $('#title .l3');
const mvDot = $('#move .dot'), mvNum = $('#move .num'), mvSan = $('#move .san');
const heroBadge = $('#hero .badge'), heroSan = $('#hero .san'), heroCap = $('#hero .cap');
const oRes = $('#outro .res'), oWho = $('#outro .who'), oNick = $('#outro .nick');
const css = (el, o, tr = '') => { el.style.opacity = o.toFixed(3); el.style.transform = tr; el.style.visibility = o > 0.002 ? 'visible' : 'hidden'; };
const NAGCOL = { brilliant: '#1fd1c4', great: '#6c9cf0', best: '#9ccc55' };

// ---------------------------------------------------------------- évaluation d'une image
function leanFor(el) { return clamp(el * DEG * 0.52, 0.06, 0.62); }
function piecePose(p, t) {
  // renvoie {pos, y, roll, spin, sx, sy, vis}
  if (p.appearT !== undefined && t < p.appearT) return { vis: false };
  let sq = p.start, lastLand = p.appearT ?? -9, lastM = null;
  for (const m of p.segs) {
    if (t >= m.t) { sq = m.to; lastLand = m.t; lastM = m; continue; }
    if (t >= m.t0) {
      const u = (t - m.t0) / m.dur, a = sqPos(m.frm), b = sqPos(m.to);
      const dx = b.x - a.x;
      if (m.hero >= 0.8) {
        const lift = 1.1 + 0.2 * m.hero;
        const hu = eInOutCubic((u - 0.12) / 0.74);
        const y = u < 0.3 ? lift * eOutCubic(u / 0.3) : u < 0.86 ? lift + 0.08 * Math.sin((u - 0.3) * 9) : lift * (1 - eInCubic((u - 0.86) / 0.14));
        const pos = a.clone().lerp(b, hu);
        return { pos, y, roll: -0.35 * Math.sin(Math.PI * clamp(u / 0.9)) * Math.sign(dx || 1), spin: 0.5 * Math.sin(Math.PI * clamp((u - 0.1) / 0.8)), sx: 1 + 0.15 * Math.sin(Math.PI * clamp(u / 0.86)), sy: 1 + 0.15 * Math.sin(Math.PI * clamp(u / 0.86)), vis: true, moving: true };
      }
      const hu = eInOutCubic(u);
      const h = (p.code[1] === 'N' ? 0.75 : 0.32) + 0.05 * m.dist;
      const pos = a.clone().lerp(b, hu);
      return { pos, y: h * 4 * u * (1 - u), roll: -0.22 * Math.sin(Math.PI * u) * Math.sign(dx || 0), spin: 0, sx: 1, sy: 1 + 0.08 * Math.sin(Math.PI * u), vis: true, moving: true };
    }
    break;
  }
  if (p.capT !== null && t >= p.capT) return { vis: false };
  const pos = sqPos(sq);
  // écrasement/rebond à l'atterrissage
  const dt = t - lastLand; let sx = 1, sy = 1;
  if (dt >= 0 && dt < 0.6) { const k = (lastM && lastM.hero >= 0.8 ? 0.32 : 0.17) * Math.exp(-dt * 9) * Math.cos(dt * 26); sy = 1 - k; sx = 1 + k * 0.7; }
  // pièce capturée : petit tremblement juste avant l'impact
  let roll = 0;
  if (p.capT !== null && t > p.capT - 0.18) roll = 0.06 * Math.sin(t * 90);
  return { pos, y: 0, roll, spin: 0, sx, sy, vis: true };
}

let lastHeroIdx = -1;
function renderFrame(tv) {
  // fin : ralenti façon « arrêt de bande »
  let t = tv;
  if (tv > TS) { const x = tv - TS; t = TS + x - x * x / 0.9; }
  const c = camAt(t);
  const { az, el } = applyCam(c, t);
  const lean = leanFor(c.el);

  bgMat.uniforms.uTime.value = t;
  bgMat.uniforms.uOff.value.set(-c.az * 0.012, c.el * 0.01 - c.d * 0.02);

  // lumières mobiles
  spots.forEach((s, i) => { const k = i ? 1 : -1;
    s.position.set(4.5 * Math.sin(t * 0.33 + i * 2.1), 9, 4.5 * Math.cos(t * 0.27 + i * 1.3));
    s.target.position.set(3.2 * Math.sin(t * 0.41 + i * 3.0) * k, 0, 3.2 * Math.cos(t * 0.37 + i * 2.2)); });

  // pièces
  for (const p of pieces) {
    const s = piecePose(p, t);
    p.pivot.visible = s.vis; if (!s.vis) continue;
    p.pivot.position.set(s.pos.x, s.y, s.pos.z);
    p.pivot.rotation.set(0, az + (s.spin || 0), 0);
    p.inner.rotation.set(-lean, 0, s.roll || 0);
    p.mesh.scale.set(PSCALE * s.sx, PSCALE * s.sy, PSCALE);
    // éclat lumineux (couleur du symbole) sur la pièce qui vient de jouer un coup clé
    let em = 0, emc = 0xffffff;
    for (const m of p.segs) { if (m.nag && t >= m.t - 0.1 && t < m.t + 1.2) { em = Math.max(em, m.hero >= 0.8 ? (t < m.t ? 0.5 : 0.9 * Math.exp(-(t - m.t) * 2.5)) : 0.3 * Math.exp(-(t - m.t) * 4)); emc = COL[m.nag]; } }
    p.mats[0].emissive.setHex(emc).multiplyScalar(em); p.mats[1].emissive.setHex(emc).multiplyScalar(em * 1.6);
  }

  // dernier coup / échec / symbole
  let last = null; for (const m of MOVES) if (m.t <= t) last = m;
  let moving = null; for (const m of MOVES) if (m.t0 <= t && t < m.t) moving = m;
  [hlFrom, hlTo, hlKing, hlNag, ...hlPath].forEach(q => q.visible = false);
  if (last) {
    const age = t - last.t;
    const fadeOut = moving ? 1 - smooth((t - moving.t0) / Math.max(0.05, moving.dur * 0.6)) : 1;
    const a = smooth(age / 0.12) * fadeOut;
    hlFrom.visible = hlTo.visible = a > 0.01;
    hlFrom.position.copy(sqPos(last.frm)).setY(0.006); hlTo.position.copy(sqPos(last.to)).setY(0.006);
    hlFrom.material.opacity = 0.34 * a; hlTo.material.opacity = 0.48 * a;
    const ofade = 1 - smooth((t - OUTRO_T - 0.6) / 0.6);
    hlFrom.material.opacity *= ofade; hlTo.material.opacity *= ofade;
    if (last.nag) { hlNag.visible = true; hlNag.material.color.setHex(COL[last.nag]); hlNag.position.copy(sqPos(last.to)).setY(0.007); hlNag.material.opacity = 0.62 * a * lerp(0.35, 1, ofade); hlTo.visible = false; }
    if (last.check) {
      const pulse = 0.55 + 0.25 * Math.sin(age * 14);
      hlKing.visible = true; hlKing.position.copy(sqPos(last.king)).setY(0.008); hlKing.material.opacity = pulse * (moving ? fadeOut : 1);
      last.path.forEach((sq, i) => { const q = hlPath[i]; q.visible = true; q.position.copy(sqPos(sq)).setY(0.0075);
        q.material.opacity = 0.45 * Math.exp(-Math.max(0, age - i * 0.04) * 2.2) * smooth((age - i * 0.04) / 0.06); });
    }
  }
  // roi mat de fait : case rouge à la fin
  if (t > OUTRO_T + 0.4) { hlKing.visible = true; hlKing.position.copy(sqPos(TL.matedKing || 'h8')).setY(0.008); hlKing.material.opacity = (0.5 + 0.2 * Math.sin(t * 6)) * smooth((t - OUTRO_T - 0.4) / 0.2); }

  if (threat) {
    const u = t - threat.t0; const on = u >= 0;
    threat.g.visible = threat.target.visible = on;
    if (on) {
      const fade = 1 - smooth((tv - TS - 0.05) / 0.3);
      threat.mesh.scale.set(1, Math.max(0.001, eOutBack(u / 0.3, 1.4)), 1);
      threat.mat.opacity = (0.62 + 0.14 * Math.sin(u * 9)) * smooth(u / 0.08) * fade;
      threat.target.material.opacity = (0.42 + 0.18 * Math.sin(u * 9 + 1)) * smooth((u - 0.15) / 0.2) * fade;
    }
  }
  FX.forEach(f => f.update(t));
  dust.update(t);

  // vitrine HUD
  const trayVis = 1 - smooth((t - OUTRO_T) / 0.4);
  const n = tray.length;
  tray.forEach(o => {
    const ta = o.m.t + 0.18; const u = (t - ta) / 0.45;
    o.g.visible = u > 0 && trayVis > 0.01; if (!o.g.visible) return;
    const k = 0.5 * eOutBack(u, 2.6) * trayVis;
    o.g.scale.setScalar(k);
    o.g.position.set((o.i - (n - 1) / 2) * 0.62, 1.36 + 0.03 * Math.sin(t * 2 + o.i), -10);
    o.g.rotation.set(0.12, 0.45 * Math.sin(t * 1.1 + o.i * 1.4), 0);
    o.glow.material.color.setHex(0xff2a4a).multiplyScalar(1.4 + 4 * Math.exp(-Math.max(0, t - ta) * 3));
  });

  // post
  let flash = 0, red = 0, teal = 0, ca = 0;
  for (const m of MOVES) { const dt = t - m.t; if (dt < 0 || dt > 1.5) continue;
    if (m.hero >= 0.8) { flash += 0.28 * Math.exp(-dt * 12); teal += 0.13 * Math.exp(-dt * 2.5); ca += 0.007 * Math.exp(-dt * 6); }
    if (m.check) { red += 0.2 * Math.exp(-dt * 3); ca += 0.006 * Math.exp(-dt * 8); }
    if (m.captured) { ca += 0.004 * Math.exp(-dt * 10); flash += 0.06 * Math.exp(-dt * 14); } }
  if (TL.portrait) flash += 0.32 * smooth(t / 0.035) * Math.exp(-t * 7);
  grade.uniforms.uTime.value = tv; grade.uniforms.uFlash.value = Math.min(flash, 0.6);
  grade.uniforms.uRed.value = red; grade.uniforms.uTeal.value = teal; grade.uniforms.uCA.value = ca;
  grade.uniforms.uSat.value = tv > TS ? 1 - smooth((tv - TS) / 0.35) * 0.85 : 1;
  grade.uniforms.uFade.value = smooth((tv - TS - 0.12) / 0.32);
  bgMat.uniforms.uGlow.value = red;

  updateUI(t, tv, last, moving);
  composer.render();
}

function updateUI(t, tv, last, moving) {
  // titre d'intro
  const B0 = TL.beat0;
  const a1 = smooth(t / 0.22), out = 1 - smooth((t - INTRO_END) / 0.3);
  css(ui.title, Math.min(a1, out), `translateY(${(1 - eOutCubic(t / 0.4)) * 40 - smooth((t - INTRO_END) / 0.3) * 90}px)`);
  if (ui.portrait) {
    const pin = eOutCubic(t / 0.32), pout = smooth((t - INTRO_END + 0.05) / 0.32);
    css(ui.portrait, smooth(t / 0.06) * (1 - pout), `translateY(${(1 - pin) * 120 + pout * 320}px) scale(${lerp(1.22, 1, pin) * (1 + 0.018 * t)})`);
    ui.portrait.style.filter = `grayscale(1) contrast(1.08) brightness(${(1 + 0.9 * Math.exp(-t * 9)).toFixed(3)}) drop-shadow(0 0 ${(26 + 40 * Math.exp(-t * 4)).toFixed(1)}px rgba(255,45,85,.55))`;
  }
  tl1.style.letterSpacing = `${6 + 30 * (1 - eOutCubic(t / 0.6))}px`;
  const u2 = (t - B0 + 0.04) / 0.25;
  tl2.style.opacity = clamp(u2 * 3).toFixed(3);
  tl2.style.transform = `scale(${u2 < 0 ? 1.8 : lerp(1.8, 1, eOutCubic(u2))})`;
  const u3 = (t - B0 - BEAT) / 0.3; tl3.style.opacity = smooth(u3).toFixed(3); tl3.style.transform = `translateY(${(1 - eOutCubic(u3)) * 20}px)`;
  // en-tête
  const hdr = smooth((t - FIRST_T + 0.4) / 0.35) * (1 - smooth((t - OUTRO_T) / 0.3));
  css(ui.header, hdr, `translateY(${(1 - hdr) * -30}px)`);
  const firstSac = tray.length ? tray[0].m.t : 99;
  css(ui.trayLabel, smooth((t - firstSac - 0.1) / 0.3) * (1 - smooth((t - OUTRO_T) / 0.3)));
  // grand coup
  let hm = null; for (const m of MOVES) if (m.hero >= 0.8 && t >= m.t - 0.04 && (m.final ? t < OUTRO_T : t < m.t + 1.15)) hm = m;
  if (hm) {
    const u = (t - hm.t + 0.04) / 0.28, o = hm.final ? 1 - smooth((t - OUTRO_T + 0.22) / 0.22) : (1 - smooth((t - hm.t - 0.85) / 0.3));
    css(ui.hero, Math.min(clamp(u * 2), o), `scale(${lerp(1.35, 1, eOutBack(u, 1.8))})`);
    const col = NAGCOL[hm.nag]; ui.hero.style.setProperty('--glow', col);
    heroBadge.style.background = col; heroBadge.textContent = hm.nag === 'brilliant' ? '!!' : '!';
    heroBadge.style.color = '#fff'; heroBadge.style.boxShadow = `0 0 50px ${col}, inset 0 -8px 0 rgba(0,0,0,.18)`;
    heroSan.textContent = hm.label.replace(/^\d+\.(\.\.)?\s*/, '').replace(/!+$/, '');
    if (heroCap.textContent !== hm.caption) { heroCap.textContent = hm.caption; fitText(heroCap); }
    if (heroSan.dataset.fit !== heroSan.textContent) { fitText(heroSan, 820); heroSan.dataset.fit = heroSan.textContent; }
  } else css(ui.hero, 0);
  // pastille du coup courant
  const showM = (!hm && last && t < OUTRO_T) ? last : null;
  if (showM) {
    const u = (t - showM.t) / 0.16;
    css(ui.move, smooth(u) * smooth((t - FIRST_T + 0.1) / 0.2), `scale(${lerp(1.12, 1, smooth(u))})`);
    mvDot.style.background = showM.white ? '#f3efe6' : '#3b3547';
    const parts = showM.label.match(/^(\d+\.(?:\.\.)?)\s*(.*)$/);
    mvNum.textContent = parts ? parts[1] : ''; mvSan.textContent = parts ? parts[2] : showM.label;
    ui.move.classList.toggle('check', !!showM.check);
  } else css(ui.move, 0);
  if (ui.threat && TL.threat) {
    const u = (t - TL.threat.t - 0.12) / 0.25;
    css(ui.threat, smooth(u) * (1 - smooth((tv - TS - 0.05) / 0.3)), `scale(${lerp(1.25, 1, eOutBack(u, 1.6))})`);
  }
  // fin
  const o0 = TL.outroTextT ?? OUTRO_T + 0.75;
  const uo = (t - o0) / 0.3;
  css(ui.outro, smooth(uo * 2) * (1 - smooth((tv - DUR + 0.6) / 0.3)), '');
  oRes.style.transform = `scale(${uo < 0 ? 2 : lerp(2, 1, eOutBack(uo, 1.6))})`;
  oWho.style.opacity = smooth((t - o0 - BEAT) / 0.25).toFixed(3); oWho.style.transform = `translateY(${(1 - eOutCubic((t - o0 - BEAT) / 0.3)) * 24}px)`;
  oNick.style.opacity = smooth((t - o0 - 2 * BEAT) / 0.3).toFixed(3);
}

window.renderFrame = renderFrame;
window.TLINFO = { duration: DUR, fps: 30 };
await document.fonts.ready;
// les canevas des textures dessinées avec Mont : on les redessine après chargement des polices
renderFrame(0);
window.ready = true;
