"""Etape 2 : veste techwear a capuche/col montant, haut zippe, t-shirt, sangles, poches, manches bouffantes."""
import numpy as np
from math import pi
from common import *
RIB = lambda n, a: (lambda th, y: a*np.sign(np.cos(th*n))*abs(np.cos(th*n))**.5)

def hood():
    """Col-entonnoir ouvert devant : profils (rayon x, avant, arriere, y avant, y cote, y arriere)."""
    K = np.array([(50, 30, 44, 186, 176, 194), (66, 41, 62, 181, 171, 187), (75, 46, 72, 171, 164, 174), (77.5, 48, 75, 163, 157, 163), (69, 48, 62, 152, 143, 144), (67, 53, 58.5, 144, 130, 124), (67.5, 57, 59.5, 139.5, 116, 105),
                  (67, 57.5, 59, 138, 113.6, 102.6), (65.5, 56.5, 57.5, 138, 113.6, 102.6), (64, 55, 56, 140, 117, 106), (58, 47, 49, 150, 134, 126), (46, 34, 36, 164, 156, 150), (34, 24, 28, 176, 172, 168)], float)
    t = np.linspace(0, len(K)-1, 100); K = np.stack([PchipInterpolator(np.arange(len(K)), K[:, i])(t) for i in range(6)], 1); m = 150; V = []
    f = facets([(100, .1, 9, 0), (128, .8, 9, .3), (146, 1.8, 11, 0), (160, 2.6, 12, .5), (176, 2.2, 11, 0), (196, .5, 9, .4)], 5, 66); sk = strokes([(100, 128, 172, 150, 9, 3.2), (188, 150, 262, 128, 9, 3.0), (60, 150, 120, 168, 7, 2.4), (300, 150, 240, 168, 7, 2.4), (150, 178, 210, 172, 6, 1.6), (180, 126, 180, 190, 11, 2.6), (150, 140, 176, 176, 8, 2.2), (210, 140, 184, 176, 8, 2.2)], 66)
    for q, (rx, rf, rb, yf, ys, yb) in zip(t, K):
        g0 = np.arcsin(min(.95, (22.5+max(0, q-7)*1.)/rx)); th = np.linspace(g0, 2*pi-g0, m); c = np.cos(th); s = np.sin(th); y = ys+(yf-ys)*np.maximum(c, 0)**1.1+(yb-ys)*np.maximum(-c, 0)**1.4
        n = 2.35; X = rx*np.sign(s)*abs(s)**(2/n); D = np.where(c > 0, -rf, rb)*abs(c)**(2/n); w = np.clip(1-abs(q-3)/4.5, 0, 1) if q < 8 else 0
        h = (f(th, y)+sk(th, y))*w; r = np.hypot(X, D); X = X*(1+h/r); D = D*(1+h/r); V.append(np.stack([197+X, 497+D, y], 1))
    V = np.stack(V); V[..., 0] = gaussian_filter(V[..., 0], .8, mode='nearest'); V[..., 1] = gaussian_filter(V[..., 1], .8, mode='nearest'); uu, vv = np.meshgrid(np.linspace(0, 9, m), t*.35)
    return V.reshape(-1, 3), [f_[::-1] for f_ in grid_faces(100, m, False)], np.stack([uu, vv], -1).reshape(-1, 2), V

GAP = lambda y: (np.interp(y, [150, 200, 250, 385], [179, 178, 175, 164]), np.interp(y, [150, 200, 300, 385], [219, 225, 227, 233]))
SLEEVE = [(163, 252, 270, 492, 515, 2), (168, 248, 280, 484, 525, 2), (175, 246, 289, 479, 531, 2.1), (195, 248, 297, 477, 538, 2.2), (217, 250, 304, 475, 545, 2.2), (245, 252, 310, 474, 552, 2.2), (267, 254, 316, 473, 557, 2.2), (283, 256, 327, 471, 561, 2.1),
          (292, 258, 334, 470, 563, 2.1), (306, 262, 330, 471, 561, 2.1), (320, 268, 339, 470, 561, 2.1), (334, 276, 342, 473, 554, 2.1), (345, 282, 337, 477, 542, 2.1), (351, 289, 329, 482, 528, 2.1), (354, 293, 325, 485, 520, 2)]

def sleeve(seed):
    f = facets([(163, .1, 6, 0), (185, .8, 6, .3), (215, 1.5, 6, 0), (245, 2.0, 6, .5), (268, 2.8, 7, 0), (283, 4.2, 8, .5), (296, 4.6, 8, 0), (309, 4.6, 9, .5), (323, 4.6, 9, 0), (336, 3.6, 10, .5), (347, 1.8, 11, 0), (355, 0, 11, .5)], seed, 38)
    k = strokes([(20, 190, 60, 262, 9, 2.8), (150, 200, 120, 268, 9, 2.6), (-60, 215, -20, 280, 8, 2.4), (200, 270, 120, 300, 7, 3), (20, 300, 100, 322, 7, 3), (-70, 318, 20, 300, 6, 2.5), (170, 318, 90, 338, 6, 2.6)], 38)
    s = loft(SLEEVE, 112, 1.6, [f, k], smooth=.7)
    c = merge([loft([(346, 291, 328, 482, 524, 2.2), (351, 288, 333, 478, 523, 2.3), (362, 289, 333, 478, 520, 2.3), (373, 290, 331.5, 479, 517, 2.3)], 160, 1.5, RIB(26, .45), hem=(0, 16), hem_in=3)]); return s, c

def build():
    p = Part('Veste')
    # --- corps
    fold = [facets([(150, .1, 10, 0), (200, 1.0, 9, .3), (235, 1.7, 10, 0), (265, 2.2, 11, .5), (292, 2.6, 12, 0), (316, 2.8, 13, .5), (336, 3.0, 15, 0), (350, 1.2, 16, .5), (358, 0, 12, 0)], 3, 75),
            strokes([(38, 205, 62, 290, 9, 2.6), (-42, 215, -65, 300, 9, 2.6), (150, 200, 128, 300, 11, 3), (212, 200, 235, 300, 11, 3), (165, 240, 190, 330, 10, 2.4), (100, 250, 120, 335, 9, 2.6), (258, 250, 238, 335, 9, 2.6), (30, 290, 60, 340, 8, 2.4), (-30, 290, -62, 342, 8, 2.4)], 75)]
    body = p.add(loft([(150, 172, 222, 470, 512, 2), (158, 148, 246, 462, 522, 2.1), (166, 126, 268, 457, 530, 2.3), (175, 114, 280, 452, 536, 2.4), (190, 117, 277, 446, 541, 2.4), (215, 122, 272, 437, 547, 2.4), (240, 125, 269, 429, 551, 2.4), (270, 125, 269, 420, 554, 2.4), (300, 121, 273, 412, 556, 2.4), (325, 117, 278, 406, 557, 2.4), (343, 113.5, 282, 402, 557, 2.4), (352, 114, 282, 403, 553, 2.4), (357, 117, 280, 406, 549, 2.4)], 210, 1.7, fold, gap=GAP), 'charbon')
    band = p.add(loft([(351, 116, 281, 404, 549, 2.4), (357, 111.5, 285, 400.5, 553, 2.4), (376, 110.5, 286.5, 400, 552, 2.4), (394, 110, 287.5, 401, 550, 2.4)], 330, 1.8, [RIB(64, .4), facets([(350, .5, 13, 0), (372, 1.2, 13, .5), (394, 1.4, 12, 0)], 8, 80)], gap=GAP, yoff=lambda th: 7*np.maximum(np.cos(th), 0)-4*np.maximum(-np.cos(th), 0), hem=(0, 14)), 'anthracite')
    # --- haut zippe + t-shirt + pan arriere
    sh = p.add(loft([(128, 176, 220, 459, 509, 2.1), (146, 174, 222, 458, 512, 2.1), (156, 170, 226, 458, 515, 2.1), (166, 152, 242, 456, 520, 2.2), (180, 138, 256, 452, 527, 2.3), (215, 134, 260, 443, 535, 2.4), (260, 136, 258, 431, 541, 2.4), (300, 134, 260, 421, 543, 2.4), (335, 128, 268, 414, 544, 2.4), (357, 128, 270, 413, 544, 2.4)], 160, 1.8,
        [facets([(140, .3, 8, 0), (175, .8, 8, .3), (220, 1.5, 9, 0), (265, 2.2, 10, .5), (300, 2.6, 11, 0), (330, 2.8, 12, .5), (357, 1.6, 12, 0)], 14, 65), strokes([(-14, 215, 10, 300, 8, 2.4), (16, 235, -8, 330, 7, 2.2)], 65)], hem=(14, 8)), 'anthracite')
    ts = p.add(loft([(338, 131, 266, 417, 541, 2.4), (370, 125, 274, 413, 545, 2.4), (394, 121, 278, 412, 546, 2.4)], 150, 1.6, [facets([(338, .5, 9, 0), (356, 2.0, 11, .5), (374, 2.4, 12, 0), (394, 1.8, 11, .5)], 21, 70), strokes([(-25, 352, 5, 384, 7, 2.6), (28, 350, 2, 372, 6, 2.2)], 70)], yoff=lambda th: 24*np.maximum(-np.cos(th), 0)**.8, hem=(0, 10)), 'tshirt')
    for sx, side in ((1, 1), (-1, -1)):          # pans noirs qui depassent sous l'ourlet (vue de profil)
        th = [(385, 126, 272, 410, 548, 2.4), (412, 122, 276, 412, 547, 2.4)]
        g = loft(th, 60, 1.6, facets([(385, .5, 9, 0), (412, 2, 9, .5)], 4, 70)); V = np.array(g[0]); a = np.degrees(np.arctan2(V[:, 0]-199, -(V[:, 1]-479))); keep = (sx*a > 62)*(sx*a < 142); F = [f for f in g[1] if all(keep[i] for i in f)]; p.add((V, F, g[2]), 'anthracite')
    # --- manches
    trees = {}
    for sg in (1, -1):
        s, c = sleeve(31 if sg > 0 else 47); s, c = (s, c) if sg > 0 else (mirror(s, 198.5), mirror(c, 198.5)); p.add(s, 'charbon'); p.add(c, 'anthracite'); trees[sg] = bvh(s)
    # --- capuche / col montant
    hv, hf, hu, HG = hood(); hd = p.add((hv, hf, hu), 'charbon')
    tb = bvh(body, band); th = bvh(hd); tall = bvh(body, band, sh, ts); tsH = bvh(sh)
    # fermeture eclair sur les bords
    d = Part('Veste_details')
    for i, sg in ((0, -1), (1, 1)):
        ys = np.linspace(186, 386, 60); C = [at(tb, 'F', GAP(y)[i]+sg*1.6, y, .3)[0] for y in ys]; d.add(zipper(gaussian_filter1d(np.array(C), 1.5, axis=0, mode='nearest')), 'metal')
        e = HG[20:74, -1 if i == 0 else 0]; d.add(zipper(e+[0, -.4, 0], .75), 'metal'); d.add(strap([e[-1]+[sg*k, -.6, 0] for k in (0, 1.5, 3.)], 4, (0, -1, 0), .8, n=4), 'patch')
        q = [GAP(y)[i]+sg*13 for y in (192, 250, 345)]; d.add(seam(tb, 'F', list(zip(q, (192, 250, 345)))), 'noir')
        for y in (212, 262, 318, 372): c, n = at(tb, 'F', GAP(y)[i]+sg*7.5, y, .1); d.add(rivet(c, n, 1.5, .8), 'metal_sombre')
    # pattes a boucle sur le col
    for sg in (-1, 1):
        x = lambda v: 197+sg*v; d.add(patch(th, 'F', [(x(27), 141), (x(53), 133), (x(53), 146), (x(27), 154.5)], .4, 1.2, 2.5, r=2.5), 'cuir'); c, n = at(th, 'F', x(45), 142.5, 2.3); u = unit(np.cross([0, 0, 1], n)); d.add(buckle(c, u, np.cross(n, u), 9, 13, 1.3), 'metal_sombre')
        for v in (30, 35): c, n = at(th, 'F', x(v), 146.5, 1.6); d.add(rivet(c, n, .9, .7), 'metal')
        d.add(strap([(x(24), at(tb, 'F', x(24), 186)[0][1]-1.5, 186), (x(25), at(tb, 'F', x(25), 200)[0][1]-1.5, 200)], 5, (0, -1, 0), 1, n=6), 'sangle')
    # --- sangle diagonale
    g, C, N = drape(tall, 'F', [(264, 164), (246, 183), (227, 199), (180, 227), (148, 252), (129, 279)], 15.5, .9, 1.7, taut=9); d.add(g, 'sangle')
    i = int(np.argmin(np.hypot(C[:, 0]-227, C[:, 2]-199))); T = unit(C[i+2]-C[i-2]); d.add(buckle(C[i]+N[i]*1.3, T, np.cross(N[i], T), 20, 21, 2.7, r=3), 'metal')
    for j in (i+12, i+15, i+29, i+36, i+44):     # passants
        W = np.cross(N[j], unit(C[j+1]-C[j-1])); d.add(ribbon(*(np.array([C[j]-W*8.4*-1+N[j]*.2-N[j]*1.2*0, C[j]-W*8.4+N[j]*.2])[None].repeat(2, 0)+np.array([-1, 1])[:, None, None]*unit(C[j+1]-C[j-1])*1.7).transpose(1, 0, 2), N[j], .9), 'cuir')
    for j in (i+20, i+24): d.add(rivet(C[j]+N[j]*.1, N[j], 1.1, .6), 'noir')
    g, C2, N2 = drape(tb, 'B', [(204, 184), (172, 218), (150, 243), (124, 270)], 11.5, .5, 1.4, taut=11); d.add(g, 'sangle'); g, C3, N3 = drape(tb, 'B', [(174, 216), (215, 249), (240, 280), (268, 306)], 11.5, 1.7, 1.4, taut=11); d.add(g, 'sangle')
    for CC, NN, x, w in ((C2, N2, 172, 15), (C3, N3, 237, 12)): i = int(np.argmin(abs(CC[:, 0]-x))); T = unit(CC[i+1]-CC[i-1]); d.add(buckle(CC[i]+NN[i]*2, T, np.cross(NN[i], T), w, 15, 1.8), 'metal')
    # --- poches poitrine, plaques grises, poches basses
    d.add(patch(tb, 'F', [(131, 224), (160, 220), (161, 236), (146, 241), (131, 239)], .4, 1.3, 3, .3, smooth=.5), 'charbon'); d.add(patch(tb, 'F', [(132, 238), (160, 236), (159, 262), (133, 264)], .1, .8, 3, .3, smooth=.4), 'charbon')
    d.add(patch(tb, 'F', [(240, 221), (263, 223), (263, 262), (240, 262)], .3, 1.0, 3, .3, smooth=.5), 'charbon'); d.add(patch(tb, 'F', [(241, 240), (260, 240.5), (260, 251), (241, 251)], 2.6, .8, 2.5, smooth=.5), 'patch')
    for x, y in ((135, 235), (156, 233), (243, 226), (260, 227), (243, 246), (257, 246)): c, n = at(tb, 'F', x, y, 1.4 if y != 246 else 3.6); d.add(rivet(c, n, 1.2, .8), 'metal_sombre')
    for sg in (-1, 1):
        x = lambda v: 197.5+sg*v; d.add(patch(tb, 'F', [(x(62), 296), (x(70), 298), (x(76), 338), (x(67), 338)], .3, 1.3, 3, smooth=.5), 'anthracite')
        for v, y in ((67, 303), (71, 330)): c, n = at(tb, 'F', x(v), y, 1.6); d.add(rivet(c, n, 1.3, .8), 'metal')
        d.add(seam(tb, 'F', [(x(48), 262), (x(52), 300), (x(50), 345)]), 'noir'); d.add(seam(tb, 'B', [(x(60), 200), (x(52), 260), (x(56), 345)]), 'noir')
    d.add(seam(tb, 'B', [(198, 200), (198, 345)], .35), 'noir'); d.add(seam(th, 'B', [(197, 107), (197, 135), (197, 184)], .5), 'noir'); d.add(patch(tb, 'B', [(161, 201), (134, 203), (135, 224), (161, 222)], .3, 1.0, 3, smooth=.6), 'gris')
    d.add(seam(tb, 'B', [(157, 207), (152, 214), (147, 208), (143, 215), (139, 209)], .45, 1.6, 24), 'patch')
    for y0, y1 in ((247, 256), (262, 272)): d.add(patch(tb, 'L', [(451, y0), (459, y0), (459, y1), (451, y1)], .4, .8, 2, smooth=.5), 'patch')
    d.add(seam(tb, 'L', [(463, 215), (463, 330)]), 'noir'); d.add(seam(tb, 'R', [(463, 215), (463, 330)]), 'noir')
    # --- poches de manche
    dn = lambda sg: unit([sg*.27, .04, 1.]); o = lambda sg: unit([sg*1., -.18, -.2]); mx = lambda x, sg: x if sg > 0 else 397-x
    def frame(sg): N_ = o(sg); D_ = dn(sg); D_ = unit(D_-N_*(D_@N_)); return N_, D_, np.cross(D_, N_)
    N_, D_, U = frame(1); c = np.array([307, 507, 241.]); f = lambda a, b, k=0: c+U*a+D_*b+N_*k
    d.add(box(f(0, 3), U, D_, N_, 44, 58, 15, 3, 1.5), 'charbon'); d.add(box(f(0, -19, 3), U, D_, N_, 48, 23, 13, 2.5, .8), 'charbon')
    fr = -1 if U[1] > 0 else 1
    d.add(strap([f(0, -32, 10.6), f(0, -8, 11.2), f(0, 6, 9.8), f(0, 30, 9.6), f(0, 45, 5)], 8, N_, 1.1, 24), 'patch'); d.add(buckle(f(0, -8, 13), U, D_, 12, 9, 1.5), 'metal'); d.add(box(f(0, -14, 10.8), U, D_, N_, 13, 8, 3, 1), 'cuir')
    for a, b in ((-19, -13), (19, -13), (-17, 27), (17, 27)): d.add(rivet(f(a, b, 9.9 if b < 0 else 8.2), N_, 1.2, .8), 'metal')
    for b in (12, 17, 22): d.add(box(f(0, b, 11), U, D_, N_, 3.4, 2.2, .8, .3, k=3), 'noir')
    d.add(box(f(12, 24, 8.7), U, D_, N_, 9, 1.4, 1., .4, k=3), 'patch')
    N_, D_, U = frame(-1); c = np.array([397-307.5, 507, 236.]); d.add(box(f(0, 4), U, D_, N_, 40, 50, 11, 3, 1.2), 'charbon'); d.add(box(f(0, -14, 2.4), U, D_, N_, 43, 19, 11, 2.4, .8), 'charbon'); d.add(box(f(-8*fr*-1, 3, 7), U, D_, N_, 17, 13, 1.6, .6), 'patch'); d.add(box(f(4, -14, 8.2), U, D_, N_, 9, 13, 2, .8), 'gris')
    for a, b in ((-17, -9), (17, -9), (-15, 24), (15, 24)): d.add(rivet(f(a, b, 8.2 if b < 0 else 6.3), N_, 1.2, .8), 'metal')
    for sg in (1, -1):                            # bandes grises d'epaule + coutures d'epaule
        d.add(patch(trees[sg], 'F', [(mx(272, sg), 169), (mx(284, sg), 173), (mx(286, sg), 180), (mx(276, sg), 176)], .3, .8, 2, smooth=.3), 'gris')
    # --- zip et bouton du haut
    C = np.array([at(tsH, 'F', x, y, .3)[0] for x, y in zip(np.linspace(192, 189, 40), np.linspace(180, 272, 40))]); C = gaussian_filter1d(C, 1.5, axis=0, mode='nearest'); d.add(zipper(C, .7), 'metal_sombre'); d.add(box(C[1]+[0, -1.6, 4], (1, 0, 0), (0, 0, 1), (0, -1, 0), 3.4, 9, 1.4, .6, k=3), 'metal'); d.add(tube([C[1]+[0, -1.6, 9], C[1]+[0, -2., 19]], .8), 'metal')
    d.add(seam(tsH, 'F', [(198, 130), (198, 178)], .4), 'noir'); d.add(seam(tsH, 'F', [(178, 147), (198, 149), (218, 147)], .4), 'noir')
    for y in (134, 158, 170): c, n = at(tsH, 'F', 195, y, .1); d.add(rivet(c, n, 1.3, .8), 'metal')
    # tirette du zip droit
    c, n = at(tb, 'F', GAP(292)[1]+.5, 292, 1); d.add(strap([c, c+[0, -1, 18]], 4.5, (0, -1, 0), 1, 6), 'sangle_grise')
    p.build(42); d.build(38)
