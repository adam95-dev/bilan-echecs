"""Helpers partages. Toute la modelisation se fait en PIXELS DE LA FICHE :
   x = abscisse vue de face, d = abscisse vue de profil (avant = petit), y = ordonnee (bas = grand).
   P(x,d,y) convertit en metres (perso 1,80 m, face vers -Y, Z vers le haut)."""
import bpy, os, numpy as np
from math import pi
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
from scipy.interpolate import PchipInterpolator, LinearNDInterpolator
from scipy.ndimage import gaussian_filter, maximum_filter1d, gaussian_filter1d

ROOT = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(ROOT, 'tex'); os.makedirs(TEX, exist_ok=True)
CX, CD, Y0 = 197.0, 490.0, 910.0
S = 1.80/888

def P(q):
    q = np.asarray(q, float)
    return np.stack([(q[..., 0]-CX)*S, (q[..., 1]-CD)*S, (Y0-q[..., 2])*S], -1)

def unit(v):
    v = np.asarray(v, float); return v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

# ------------------------------------------------------------------ materiaux
def srgb(r, g, b):
    c = np.array([r, g, b])/255; return tuple(np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4))

def weave_normal():
    p = os.path.join(TEX, 'weave_n.png')
    n = 256; u, v = np.meshgrid(np.arange(n), np.arange(n))
    h = np.sin((u+v)*2*pi*24/n)*.5+np.sin(v*2*pi*48/n)*.25
    r = np.random.default_rng(1).normal(size=(n, n)); h += gaussian_filter(r, 1.2, mode='wrap')*1.0
    gx = (np.roll(h, -1, 1)-np.roll(h, 1, 1))*.35; gy = (np.roll(h, -1, 0)-np.roll(h, 1, 0))*.35
    N = unit(np.stack([-gx, -gy, np.ones_like(h)], -1))*.5+.5
    import cv2; cv2.imwrite(p, (N[..., ::-1]*255).astype('uint8')); return p

SPEC = {  # nom: (couleur sRGB, rugosite, metal, trame)
 'charbon': ((43, 38, 42), .62, 0, .5), 'anthracite': ((34, 30, 34), .58, 0, .5), 'pantalon': ((41, 36, 40), .64, 0, .5),
 'doublure': ((23, 20, 23), .8, 0, .3), 'sangle': ((29, 26, 29), .45, 0, .6), 'sangle_grise': ((98, 92, 104), .55, 0, .6),
 'tshirt': ((98, 95, 99), .8, 0, .4), 'gris': ((108, 105, 112), .5, 0, .3), 'patch': ((150, 147, 154), .5, 0, .3),
 'cuir': ((25, 22, 25), .54, 0, .15), 'metal': ((190, 188, 192), .28, 1, 0), 'metal_sombre': ((90, 87, 92), .35, 1, 0),
 'peau': ((214, 176, 160), .55, 0, 0), 'cheveux': ((34, 29, 32), .46, 0, 0), 'semelle': ((205, 201, 208), .5, 0, 0),
 'semelle_gris': ((140, 136, 146), .55, 0, 0), 'noir': ((17, 15, 17), .5, 0, 0), 'visage': ((214, 176, 160), .55, 0, 0)}

def mat(name):
    m = bpy.data.materials.get(name)
    if m: return m
    col, rough, metal, tr = SPEC[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*srgb(*col), 1); b.inputs['Roughness'].default_value = rough
    tr *= .45
    b.inputs['Metallic'].default_value = metal
    if not metal and name not in ('peau', 'visage'): b.inputs['Specular IOR Level'].default_value = .28
    m.diffuse_color = (*srgb(*col), 1)
    def tex(path, data):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(path, check_existing=True)
        t.image.pack()
        if data: t.image.colorspace_settings.name = 'Non-Color'
        return t
    if tr:
        t = tex(weave_normal(), True); nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = tr
        nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if name in ('peau', 'visage'):
        b.inputs['Subsurface Weight'].default_value = .12; b.inputs['Subsurface Radius'].default_value = (.01, .004, .002)
    if name == 'visage':
        t = tex(os.path.join(TEX, 'visage.png'), False); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m

# ------------------------------------------------------------------ accumulateur de geometrie
class Part:
    """Accumule des elements (V en px fiche, F, UV par sommet, materiau) -> un seul objet Blender."""
    def __init__(s, name): s.name = name; s.V = []; s.F = []; s.UV = []; s.M = []; s.n = 0; s.mats = []
    def add(s, geo, m):
        V, F, UV = geo
        if m not in s.mats: s.mats.append(m)
        s.V.append(np.asarray(V, float)); s.UV.append(np.asarray(UV, float))
        s.F += [tuple(int(i)+s.n for i in f) for f in F]; s.M += [s.mats.index(m)]*len(F); s.n += len(V)
        return geo
    def build(s, angle=38):
        me = bpy.data.meshes.new(s.name); V = P(np.concatenate(s.V)); me.from_pydata(V.tolist(), [], s.F)
        uv = me.uv_layers.new(name='UV'); li = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', li)
        uv.data.foreach_set('uv', np.concatenate(s.UV)[li].astype('f').ravel())
        for m in s.mats: me.materials.append(mat(m))
        me.polygons.foreach_set('material_index', s.M); me.polygons.foreach_set('use_smooth', [True]*len(s.F))
        me.validate(); me.update(); me.set_sharp_from_angle(angle=np.radians(angle))
        import bmesh; bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(s.name, me); bpy.context.scene.collection.objects.link(o); return o

def bvh(*geos):
    V = []; F = []; n = 0
    for g in geos: V += [tuple(v) for v in g[0]]; F += [tuple(int(i)+n for i in f) for f in g[1]]; n += len(g[0])
    return BVHTree.FromPolygons(V, F)

def mirror(geo, cx=CX):
    V = np.array(geo[0], float); V[:, 0] = 2*cx-V[:, 0]; return V, [tuple(f[::-1]) for f in geo[1]], geo[2]

def grid_faces(nr, nc, closed):
    r, c = np.meshgrid(np.arange(nr-1), np.arange(nc if closed else nc-1), indexing='ij'); r = r.ravel(); c = c.ravel(); c2 = (c+1) % nc
    return np.stack([r*nc+c, (r+1)*nc+c, (r+1)*nc+c2, r*nc+c2], 1).tolist()

# ------------------------------------------------------------------ plis de tissu facettes
def facets(spec, seed=0, rmean=30):
    """Plis angulaires facon anime : lignes de points creux/bosses alternes (flambage de Yoshimura)
       reliees par triangulation. spec = [(y, amplitude, nb_points_autour, decalage)]"""
    rg = np.random.default_rng(seed); pts = []; h = []
    for y, amp, n, ph in spec:
        for i in range(n):
            th = (i+ph+rg.uniform(-.22, .22))*360/n; a = amp*(1 if i % 2 else -1)*rg.uniform(.55, 1.25)
            yy = y+rg.uniform(-.25, .25)*min(16, 900/n/2)
            for k in (-360, 0, 360): pts.append(((th+k)*rmean*pi/180, yy)); h.append(a*1.65)
    f = LinearNDInterpolator(np.array(pts), np.array(h), fill_value=0)
    return lambda th, y: f(np.degrees(th)*rmean*pi/180, y)

def strokes(lst, r=30):
    """Plis diriges : (th0,y0,th1,y1,largeur,amplitude) angles en degres, 0=face, 90=cote +x"""
    def f(th, y):
        out = np.zeros(np.broadcast(th, y).shape); k = r*pi/180
        for t0, y0, t1, y1, w, a in lst:
            for sh in (-360, 0, 360):
                px = (np.degrees(th)+sh)*k; ax, bx = t0*k, t1*k; L2 = (bx-ax)**2+(y1-y0)**2
                t = np.clip(((px-ax)*(bx-ax)+(y-y0)*(y1-y0))/L2, 0, 1)
                sd = ((px-ax)*(y1-y0)-(y-y0)*(bx-ax))/np.sqrt(L2); ds = np.hypot(px-ax-t*(bx-ax), y-y0-t*(y1-y0))
                prof = np.clip(1-ds/w, 0, 1); prof = np.where(sd > 0, prof**3, prof**.9)*1.55
                out += a*prof*np.sin(np.clip(t*.94+.03, 0, 1)*pi)**.6
        return out
    return f

# ------------------------------------------------------------------ loft par tranches horizontales
def loft(rows, nth=128, step=2., disp=None, gap=None, yoff=None, smooth=.8, hem=(0, 0), hem_in=4, thick=0, uvs=24.):
    """rows=[(y, x_gauche, x_droite, d_avant, d_arriere, exposant)] ; gap=f(y)->(xG,xD) ouverture frontale ;
       yoff=f(th)->decalage vertical (pondere vers le bas) ; hem=(haut,bas) longueur du revers interieur."""
    R = np.array(rows, float); y = np.linspace(R[0, 0], R[-1, 0], max(4, int(abs(R[-1, 0]-R[0, 0])/step)+1))
    c = [PchipInterpolator(R[:, 0], R[:, i])(y) for i in range(1, 6)]
    if smooth: c = [gaussian_filter1d(k, smooth, mode='nearest') for k in c]
    xl, xr, df, db, n = [k[:, None] for k in c]
    cx, cd, a, b = (xl+xr)/2, (df+db)/2, (xr-xl)/2, (db-df)/2
    def at(th):
        s, co = np.sin(th), np.cos(th)
        return cx+a*np.sign(s)*abs(s)**(2/n), cd-b*np.sign(co)*abs(co)**(2/n)
    if gap:
        g = np.array([gap(v) for v in y]); t = np.linspace(-1.35, 1.35, 541)[None]; X, _ = at(np.repeat(t, len(y), 0))
        tl = np.array([np.interp(g[i, 0], X[i], t[0]) for i in range(len(y))]); tr = np.array([np.interp(g[i, 1], X[i], t[0]) for i in range(len(y))])
        w = np.linspace(0, 1, nth)[None]; th = tr[:, None]*(1-w)+(tl[:, None]+2*pi)*w
    else: th = np.repeat(np.linspace(0, 2*pi, nth, endpoint=False)[None], len(y), 0)
    X, D = at(th); Y = np.repeat(y[:, None], nth, 1)
    nx, nd = (X-cx)/np.maximum(a, .1)**2, (D-cd)/np.maximum(b, .1)**2; l = np.hypot(nx, nd)+1e-9; nx /= l; nd /= l
    if disp is not None:
        h = np.zeros_like(X)
        for f in (disp if isinstance(disp, (list, tuple)) else [disp]): h += f(th, Y)
        h = gaussian_filter(h, .55, mode=('nearest', 'nearest' if gap else 'wrap')); X = X+nx*h; D = D+nd*h
    if yoff is not None:
        w = np.linspace(0, 1, len(y))[:, None]**2; Y = Y+yoff(th)*w
    G = [np.stack([X, D, Y], -1)]; N = np.stack([nx, nd, np.zeros_like(nx)], -1)
    def turn(i, s, L):          # revers : le tissu rentre vers l'interieur
        o = G0[i]; m = N[i]; up = np.array([0, 0, s])
        return [o-m*hem_in*.25+up*-.6, o-m*hem_in*.75+up*-.4, o-m*hem_in+up*L*.3, o-m*hem_in*1.15+up*L]
    G0 = G[0]; rowsG = list(G0)
    sgn = np.sign(R[-1, 0]-R[0, 0])
    if hem[1]: rowsG += turn(-1, -sgn, hem[1])
    if hem[0]: rowsG = turn(0, sgn, hem[0])[::-1]+rowsG
    Vg = np.stack(rowsG); nr = len(rowsG)
    if gap:                     # bords d'ouverture retournes
        off = np.zeros_like(Vg[:, 0]); 
        Nl = np.stack([np.zeros(nr), np.ones(nr)*1., np.zeros(nr)], -1)
        L = [Vg[:, 0]+Nl*3+[2, 0, 0], Vg[:, 0]+Nl*1.5]; Rr = [Vg[:, -1]+Nl*1.5, Vg[:, -1]+Nl*3-[2, 0, 0]]
        Vg = np.concatenate([np.stack(L, 1), Vg, np.stack(Rr, 1)], 1)
    nc = Vg.shape[1]; rm = float(np.mean(a+b)/2)
    uu, vv = np.meshgrid(np.linspace(0, round(2*pi*rm/uvs*2)/2, nc), Vg[:, :, 2].mean(1)/uvs)
    return Vg.reshape(-1, 3), grid_faces(nr, nc, not gap), np.stack([uu, vv], -1).reshape(-1, 2)

# ------------------------------------------------------------------ tubes, rubans, boites, boucles
def frames(C):
    T = unit(np.gradient(C, axis=0)); up = np.array([0, 1., 0]) if abs(T[0][1]) < .9 else np.array([1., 0, 0])
    A = [unit(np.cross(T[0], up))]
    for t in T[1:]: v = A[-1]-t*np.dot(A[-1], t); A.append(unit(v))
    A = np.array(A); return T, A, np.cross(T, A)

def spline(pts, n):
    pts = np.asarray(pts, float); t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1)+1e-6)]
    return PchipInterpolator(t, pts)(np.linspace(0, t[-1], n))

def tube(C, ra, rb=None, ns=10, A=None, cap=True, rib=0):
    """Tube de section elliptique le long de C ; ra/rb rayons (scalaire ou tableau). Bouts arrondis si cap."""
    C = np.asarray(C, float); n = len(C); ra = np.broadcast_to(ra, n).astype(float).copy(); rb = ra if rb is None else np.broadcast_to(rb, n).astype(float).copy()
    T, A0, B0 = frames(C)
    if A is not None: A0 = unit(A-T*np.sum(A*T, 1, keepdims=True)); B0 = np.cross(T, A0)
    if cap:
        k = np.array([.94, .7, .0]); e = np.sqrt(1-k**2)
        def ext(i, s): r = min(ra[i], rb[i]); return [C[i]+s*T[i]*r*q for q in (.34, .72, 1.)]
        s0, s1 = ext(0, -1), ext(-1, 1); kk = [.93, .66, .02]
        C = np.r_[np.array(s0[::-1]), C, np.array(s1)]; ra = np.r_[ra[0]*np.array(kk[::-1]), ra, ra[-1]*np.array(kk)]; rb = np.r_[rb[0]*np.array(kk[::-1]), rb, rb[-1]*np.array(kk)]
        A0 = np.r_[[A0[0]]*3, A0, [A0[-1]]*3]; B0 = np.r_[[B0[0]]*3, B0, [B0[-1]]*3]; n += 6
    t = np.linspace(0, 2*pi, ns, endpoint=False)
    q = (1+rib*(np.cos(5*t)-1))[None, :, None]
    V = C[:, None]+A0[:, None]*(np.cos(t)[None, :, None]*q*ra[:, None, None])+B0[:, None]*(np.sin(t)[None, :, None]*q*rb[:, None, None])
    uu, vv = np.meshgrid(np.linspace(0, 1, ns), np.linspace(0, n/12, n))
    F = [f[::-1] for f in grid_faces(n, ns, True)]
    return V.reshape(-1, 3), F, np.stack([uu, vv], -1).reshape(-1, 2)

def ribbon(L, R, N, th=1.2):
    """Bande plate epaisse entre bords L et R (n,3), N normale exterieure."""
    N = np.broadcast_to(N, L.shape); n = len(L); W = unit(R-L); e = th*.35
    pr = [L+W*e+N*th, R-W*e+N*th, R+N*(th-e), R-N*th*.3, L-N*th*.3, L+N*(th-e)]
    V = np.stack(pr, 1); F = grid_faces(n, 6, True); F = [f[::-1] for f in F]+[(5, 4, 3, 2, 1, 0), tuple((n-1)*6+i for i in range(6))]
    l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]/40; w = np.linalg.norm(R-L, axis=1).mean()/40
    uv = np.stack([np.stack([np.array([0, w, w, w, 0, 0]), np.full(6, v)], -1) for v in l])
    return V.reshape(-1, 3), F, uv.reshape(-1, 2)

def strap(C, width, N, th=1.2, n=40, twist=None):
    """Sangle libre : ligne C (px), largeur, normale N."""
    C = spline(C, n) if len(C) < n else np.asarray(C, float); T = unit(np.gradient(C, axis=0)); N = np.broadcast_to(np.asarray(N, float), C.shape)
    if twist is not None:
        a = np.linspace(0, twist, len(C))[:, None]; N = N*np.cos(a)+np.cross(T, N)*np.sin(a)
    N = unit(N-T*np.sum(N*T, 1, keepdims=True)); W = np.cross(N, T); return ribbon(C-W*width/2, C+W*width/2, N, th)

VIEW = {'F': (0, 1, 1), 'B': (0, 1, -1), 'L': (1, 0, -1), 'R': (1, 0, 1)}   # axe a, axe profondeur, sens du rayon
def cast(tree, view, a, y, default=None):
    ia, ip, s = VIEW[view]; o = np.zeros(3); o[ia] = a; o[2] = y; o[ip] = {0: CX, 1: CD}[ip]-s*400; dr = np.zeros(3); dr[ip] = s
    loc, nor, _, _ = tree.ray_cast(Vector(o), Vector(dr))
    if loc is None: return None
    nor = np.array(nor); nor = nor if nor@dr < 0 else -nor; return np.array(loc), nor

def drape(tree, view, pts, width, off=.6, th=1.3, n=70, taut=9):
    """Sangle plaquee sur une surface, tendue (ne plonge pas dans les plis). pts=[(a,y)] en vue."""
    C = spline(pts, n); T = unit(np.gradient(C, axis=0)); W = np.stack([-T[:, 1], T[:, 0]], 1); ia, ip, s = VIEW[view]; E = []
    for sg in (-1, 1):
        q = C+W*sg*width/2; dep = []
        for a, y in q: h = cast(tree, view, a, y); dep.append(np.nan if h is None else h[0][ip]*-s)
        dep = np.array(dep); ok = ~np.isnan(dep); dep = np.interp(np.arange(n), np.where(ok)[0], dep[ok]); E.append((q, dep))
    out = []
    m = [gaussian_filter1d(maximum_filter1d(e[1], taut), taut/3, mode='nearest') for e in E]
    for (q, _), dep in zip(E, m):
        V = np.zeros((n, 3)); V[:, ia] = q[:, 0]; V[:, 2] = q[:, 1]; V[:, ip] = -s*(dep+off); out.append(V)
    N = unit(np.cross(unit(np.gradient((out[0]+out[1])/2, axis=0)), out[1]-out[0])); dr = np.zeros(3); dr[ip] = -s
    N = N*np.sign(N@dr)[:, None]; g = ribbon(out[0], out[1], N, th); C3 = (out[0]+out[1])/2+N*th
    return g, C3, N

def poly_resample(poly, step):
    p = np.asarray(poly, float); q = np.roll(p, -1, 0); out = []
    for a, b in zip(p, q): k = max(1, int(np.linalg.norm(b-a)/step)); out += [a+(b-a)*i/k for i in range(k)]
    return np.array(out)

def round_poly(poly, r, k=4):
    p = np.asarray(poly, float); out = []
    for i in range(len(p)):
        a, b, c = p[i-1], p[i], p[(i+1) % len(p)]; u, v = a-b, c-b; ru = min(r, np.linalg.norm(u)*.45); rv = min(r, np.linalg.norm(v)*.45)
        s, e = b+unit(u)*ru, b+unit(v)*rv
        for t in np.linspace(0, 1, k): out.append((1-t)**2*s+2*t*(1-t)*b+t*t*e)
    return np.array(out)

def patch(tree, view, poly, off=.5, th=1.2, step=3., puff=0, r=1.5, smooth=0):
    """Empiecement : polygone (a,y) dessine en vue, projete sur la surface, avec epaisseur."""
    B = poly_resample(round_poly(poly, r), step); n = len(B); lo, hi = B.min(0), B.max(0)
    from polygon import inside
    gx, gy = np.meshgrid(np.arange(lo[0]+step/2, hi[0], step), np.arange(lo[1]+step/2, hi[1], step)); I = np.stack([gx.ravel(), gy.ravel()], 1)
    d = np.array([np.min(np.hypot(*(B-q).T)) for q in I]) if len(I) else np.zeros(0)
    I = I[inside(B, I) & (d > step*.55)] if len(I) else I.reshape(0, 2)
    r_ = delaunay_2d_cdt([Vector(v) for v in np.r_[B, I]], [], [list(range(n))], 1, 1e-4); V2 = np.array([tuple(v) for v in r_[0]]); F = [list(f) for f in r_[2]]
    ia, ip, s = VIEW[view]; pos = []; nor = []; last = None; dr = np.zeros(3); dr[ip] = -s
    hits = [cast(tree, view, *q) for q in V2]; ok = [i for i, h in enumerate(hits) if h is not None]
    if not ok: raise ValueError('patch hors surface')
    for i, q in enumerate(V2):
        h = hits[i]
        if h is None: j = min(ok, key=lambda j: np.hypot(*(V2[j]-q))); l = hits[j][0].copy(); l[ia] = q[0]; l[2] = q[1]; h = (l, hits[j][1])
        pos.append(h[0]); nor.append(h[1])
    pos = np.array(pos); nor = unit(np.array(nor)+dr*.6)
    if smooth:
        A = np.c_[V2, V2[:, 0]**2, V2[:, 1]**2, V2[:, 0]*V2[:, 1], np.ones(len(V2))]; c, *_ = np.linalg.lstsq(A, pos[:, ip], rcond=None); f = A@c
        lift = np.max((pos[:, ip]-f)*-s); pos[:, ip] = pos[:, ip]*(1-smooth)+(f-s*lift*.6)*smooth; nor = unit(nor*(1-smooth)+dr*smooth)
    db = np.array([np.min(np.hypot(*(B-q).T)) for q in V2]); isb = db < 1e-3
    h = off+th+puff*(1-np.exp(-db/ (step*1.5)))
    top = pos+nor*h[:, None]; m = len(V2); bi = [int(np.argmin(np.hypot(*(V2-b).T))) for b in B]
    low = pos[bi]-nor[bi]*1.0; V = np.r_[top, low]; ar = sum(B[i-1][0]*B[i][1]-B[i][0]*B[i-1][1] for i in range(n))
    FF = [tuple(f) for f in F]+[(bi[i], bi[(i+1) % n], m+(i+1) % n, m+i) for i in range(n)]
    uv = np.r_[V2, V2[bi]]/40; return V, FF, uv

def box(c, ux, uy, uz, w, h, t, r=2.5, puff=0, k=9):
    """Boite arrondie centree en c ; ux largeur w, uy hauteur h, uz epaisseur t (gonflee de puff)."""
    ux, uy, uz = unit(ux), unit(uy), unit(uz); V = []; F = []; UV = []
    lin = lambda L: np.r_[-L/2, -L/2+r*.3, -L/2+r, np.linspace(-L/2+r, L/2-r, k)[1:-1], L/2-r, L/2-r*.3, L/2]
    dims = (w, h, t); ax = (0, 1, 2)
    for f in range(3):
        for s in (-1, 1):
            i, j = [(1, 2), (2, 0), (0, 1)][f]; A, B = np.meshgrid(lin(dims[i]), lin(dims[j]), indexing='ij'); q = np.zeros(A.shape+(3,)); q[..., i] = A; q[..., j] = B; q[..., f] = s*dims[f]/2
            half = np.array(dims)/2-r; core = np.clip(q, -half, half); dv = q-core; q = core+unit(dv)*r*(np.linalg.norm(dv, axis=-1, keepdims=True) > 0)
            q[..., 2] += puff*np.where(q[..., 2] > 0, 1, 0)*(1-(2*q[..., 0]/w)**2).clip(0)*(1-(2*q[..., 1]/h)**4).clip(0)
            n0 = len(V)//1; nr, nc = A.shape; fs = grid_faces(nr, nc, False); fs = fs if s > 0 else [x[::-1] for x in fs]
            F += [tuple(x+n0 for x in fc)[::-1] for fc in fs]; V += q.reshape(-1, 3).tolist(); UV += np.stack([A, B], -1).reshape(-1, 2).tolist()
    V = np.array(V); return np.asarray(c)+V[:, :1]*ux+V[:, 1:2]*uy+V[:, 2:]*uz, F, np.array(UV)/40

def buckle(c, ux, uy, w, h, t=1.6, bar=True, r=2.):
    """Boucle metallique rectangulaire (cadre arrondi + ardillon)."""
    ux, uy = unit(ux), unit(uy); uz = np.cross(ux, uy); q = round_poly([(-w/2, -h/2), (w/2, -h/2), (w/2, h/2), (-w/2, h/2)], r, 4); C = np.asarray(c)+q[:, :1]*ux+q[:, 1:]*uy
    n = len(C); T = unit(np.roll(C, -1, 0)-np.roll(C, 1, 0)); A = np.cross(T, uz); k = 8; a = np.linspace(0, 2*pi, k, endpoint=False)+pi/8
    sq = np.stack([np.cos(a), np.sin(a)], 1); sq = np.sign(sq)*abs(sq)**.6
    V = C[:, None]+A[:, None]*sq[None, :, :1]*t/2+uz*sq[None, :, 1:]*t/2; idx = np.arange(n*k).reshape(n, k); F = []
    for i in range(n):
        for j in range(k): F.append((idx[i, j], idx[i, (j+1) % k], idx[(i+1) % n, (j+1) % k], idx[(i+1) % n, j]))
    g = [(V.reshape(-1, 3), F, np.zeros((n*k, 2)))]
    if bar: g.append(tube(np.array([np.asarray(c)-uy*h/2, np.asarray(c)+uz*t*.6, np.asarray(c)+uy*h/2]), t*.32, ns=6))
    return merge(g)

def merge(gs):
    V = []; F = []; U = []; n = 0
    for g in gs: V.append(np.asarray(g[0])); U.append(np.asarray(g[2])); F += [tuple(int(i)+n for i in f) for f in g[1]]; n += len(g[0])
    return np.concatenate(V), F, np.concatenate(U)

def ball(c, r, flat=1., axis=(0, -1, 0), ns=10):
    ax = unit(axis); return tube(np.array([np.asarray(c)-ax*.01, np.asarray(c)+ax*.01]), r, ns=ns) if flat == 1 else rivet(c, axis, r, r*flat)

def rivet(c, n, r=1.5, h=.8):
    n = unit(n); u = unit(np.cross(n, [.3, .2, 1])); v = np.cross(n, u); t = np.linspace(0, 2*pi, 10, endpoint=False); V = []
    for k, z in ((1, -.3), (1, .5), (.7, .9), (.02, 1)): V += list(np.asarray(c)+(np.cos(t)[:, None]*u+np.sin(t)[:, None]*v)*r*k+n*h*z)
    return np.array(V), [f[::-1] for f in grid_faces(4, 10, True)], np.zeros((40, 2))

def seam(tree, view, pts, r=.42, off=.15, n=40):
    """Couture / surpiqure : fin cordon plaque sur la surface."""
    C = spline(pts, n); ia, ip, s = VIEW[view]; Q = []
    for a, y in C:
        h = cast(tree, view, a, y)
        if h: Q.append(h[0]+h[1]*off)
    return tube(gaussian_filter1d(np.array(Q), 1, axis=0, mode='nearest'), r, ns=5, cap=False)

def at(tree, view, a, y, off=0):
    h = cast(tree, view, a, y); return h[0]+h[1]*off, h[1]

def zipper(C, r=.8, pitch=1.5):
    """Fermeture eclair : cordon metallique crante."""
    C = np.asarray(C, float); L = np.linalg.norm(np.diff(C, axis=0), axis=1).sum(); n = max(8, int(L/pitch)*4); C = spline(C, n); k = np.where((np.arange(n)//2) % 2, 1., .55); return tube(C, r*k, ns=6, cap=False)

def xform(geo, f):
    return f(np.array(geo[0], float)), geo[1], geo[2]
