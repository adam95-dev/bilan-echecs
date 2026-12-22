"""Etape 3c : baskets chunky, construites droites (talon d=560, pointe vers l'avant) puis pivotees de 20 degres."""
import numpy as np
from math import pi
from common import *
G = 910.
U_ = [0, 3, 10, 28, 52, 80, 102, 120, 131, 138, 141.5]; HW = [13, 18.5, 22.5, 23.5, 22, 24.5, 26, 24, 18.5, 11, 4]
hw = lambda u: np.interp(u, U_, HW)

def loftu(us, sec, n=44, uv=30):
    """sec(u)->(demi-largeur, h_bas, h_haut, exposant bas, exposant haut)"""
    t = np.linspace(0, 2*pi, n, endpoint=False); V = []
    for u in us:
        w, h0, h1, nb, nt = sec(u); c, s = np.cos(t), np.sin(t); e = np.where(s > 0, nt, nb); hm = h0+(h1-h0)*.35; H = np.where(s > 0, h1-hm, hm-h0)
        V.append(np.stack([197+w*np.sign(c)*abs(c)**(2/e), np.full(n, 560-u), G-(hm+H*np.sign(s)*abs(s)**(2/e))], 1))
    c0, c1 = V[0].mean(0), V[-1].mean(0); V = [c0+(V[0]-c0)*k for k in (.02, .6)]+V+[c1+(V[-1]-c1)*k for k in (.6, .02)]; m = len(V); V = np.concatenate(V)
    uu, vv = np.meshgrid(np.linspace(0, 4, n), np.arange(m)*.1); return V, grid_faces(m, n, True), np.stack([uu, vv], -1).reshape(-1, 2)

def shoe():
    L = []; add = lambda g, m: (L.append((g, m)), g)[1]; I = np.interp
    top = lambda u: I(u, [0, 12, 28, 46, 60, 74, 90, 112, 128, 141.5], [34, 36, 31, 30, 34, 29, 24, 25, 30, 27]); bot = lambda u: I(u, [0, 6, 14, 18, 24, 40, 46, 52, 66, 72, 84, 88, 100, 104, 126, 136, 141.5], [9, 3, 1, 1, 1, 1, 3, 9, 9, 3, 1, 1, 1, 1, 2, 7, 13])
    bul = lambda u: I(u, [0, 10, 22, 36, 48, 58, 70, 82, 96, 110, 124, 141], [1.5, 3.8, 1.2, 3.6, .6, 3.6, .8, 3.6, 1.2, 3.6, 2, 1])
    add(loftu(np.unique(np.r_[np.linspace(0, 141.5, 72), [6, 14, 24, 40, 46, 52, 66, 72, 84, 104]]), lambda u: (hw(u)+bul(u), bot(u), top(u), 7, 5)), 'semelle')
    sole = bvh(L[0][0])
    # patins sombres + facettes grises de la semelle
    for a, b, h in ((8, 30, 9), (53, 65, 12), (90, 106, 7), (127, 139, 14)): add(loftu(np.linspace(a, b, 8), lambda u: (hw(u)+bul(u)+.9, max(bot(u)-1.2, 0) if a != 53 else 6, h+I(u, [a, (a+b)/2, b], [-4, 0, -4]), 6, 6)), 'noir')
    for sd in 'LR':
        for q in ([(556, 27), (536, 29), (528, 12), (548, 10)], [(514, 26), (500, 29), (486, 12), (497, 10)], [(476, 22), (462, 19), (448, 10), (466, 9)]): add(patch(sole, sd, [(d, G-h) for d, h in q], .1, .7, 3, r=1), 'semelle_gris')
    add(patch(sole, 'F', [(182, G-24), (212, G-24), (207, G-16), (187, G-16)], .2, .8, 3, r=1.5), 'semelle_gris')
    # tige
    T = lambda u: I(u, [2, 8, 20, 36, 50, 60, 72, 88, 104, 120, 132, 138], [66, 72, 68, 66, 71, 73, 62, 50, 45, 41, 34, 27]); wu = lambda u: hw(u)*I(u, [0, 30, 60, 140], [.88, .88, .93, .96])
    up = add(loftu(np.linspace(2, 138, 80), lambda u: (wu(u), 20, T(u), 3, 2.5)), 'cuir'); t = bvh(up); g = lambda q: [(d, y) for d, y in q]
    for sd in 'LR':
        add(patch(t, sd, g([(470, 884), (474, 870), (490, 856), (503, 846), (512, 862), (506, 884)]), .1, 1.2, 3), 'charbon')            # quartier
        add(patch(t, sd, g([(510, 842), (520, 848), (528, 861), (541, 851), (553, 843), (552, 851), (544, 862), (529, 872), (518, 864)]), .3, 1.7, 2.5), 'gris')   # empiecement gris
        add(patch(t, sd, g([(559, 878), (556, 856), (547, 862), (533, 874), (530, 882)]), .1, 1.4, 3), 'anthracite')                     # contrefort
        c, n = at(t, sd, 499, 859, 2.4); u = unit(np.cross([0, .28, 1], n)); add(buckle(c, u, np.cross(n, u), 9, 25, 1.9), 'patch'); c, n = at(t, sd, 480, 866, 2.); add(box(c, unit(np.cross([0, 0, 1], n)), (0, .2, 1), n, 11, 8, 1.6, .7), 'patch'); c, n = at(t, sd, 480.5, 865, 3.); add(box(c, unit(np.cross([0, 0, 1], n)), (0, .2, 1), n, 5, 4, 1.6, .5), 'noir')
        c, n = at(t, sd, 518, 853, 2.2); add(rivet(c, n, 1.4, .8), 'metal')
    # empiecement clair du cou-de-pied, laçage croise
    add(loftu(np.linspace(107, 139.2, 26), lambda u: (wu(u)+1.1, 20, T(u)+1.2-1.0*max(0, (112-u)/5), 3, 2.5)), 'anthracite')   # coque de bout
    top_h = lambda u, w: np.array([197+w, 560-u, G-(20+(T(u)-20)*.35+(T(u)-20)*.65*(1-min(abs(w)/wu(u), .98)**2.5)**(1/2.5))])
    us = np.linspace(66, 100, 14); add(ribbon(np.array([top_h(u, -9)+[0, -.6, -.6] for u in us]), np.array([top_h(u, 9)+[0, -.6, -.6] for u in us]), unit([0, -.6, -1]), 1.2), 'charbon')
    ey = [66, 74, 82, 90, 98]
    for i in range(4):
        for s in (-1, 1): add(tube(np.array([top_h(ey[i]+(ey[i+1]-ey[i])*k, s*(-11+22*k))+[0, -1.4, -2.4-1.*(1-abs(2*k-1))] for k in np.linspace(0, 1, 12)]), 1.25, ns=7), 'noir')
    for u in ey:
        add(tube(np.array([top_h(u, w)+[0, -1.2, -2.2] for w in np.linspace(-12, 12, 12)]), 1.2, ns=7), 'noir')
        for s in (-1, 1): add(rivet(top_h(u, s*12.5)+[0, -.8, -1], unit([s*.7, -.4, -1]), 1.9, 1), 'metal_sombre')
    for s in (-1, 1):
        add(tube(spline([top_h(64, 0)+[0, -2, -3], (197+s*9, 488, 836), (197+s*16, 484, 842), (197+s*13, 486, 850), top_h(68, s*3)+[0, -2, -3]], 22), 1.15, ns=7), 'noir'); add(tube(spline([top_h(64, 0)+[0, -2, -3], (197+s*8, 483, 846), (197+s*17, 482, 856), (197+s*20, 484, 866)], 18), 1.15, ns=7), 'noir')
    # languette avec logo, bourrelet de col, tirant de talon
    N = unit([0, -1, -.42]); D = unit([0, -.42, 1.]); c = np.array([197, 499, 829.]); add(box(c, (1, 0, 0), D, N, 36, 36, 9, 4, 2.2), 'cuir'); f = lambda a, b: c+np.array([1., 0, 0])*a+D*b+N*(6.4+.9*(1-(a/16)**2))
    add(tube(np.array([f(*q) for q in [(-11, 5), (-9, -5), (-3, 0), (0, -3), (3, 0), (9, -5), (11, 5), (4, 2), (0, 5), (-4, 2), (-11, 5)]]), .85, ns=6, cap=False), 'patch')
    a = np.linspace(0, 2*pi, 50); ring = np.stack([197+20.5*np.sin(a), 524-26*np.cos(a), 842-5*np.cos(a)-1.5*np.cos(2*a)], 1); add(tube(ring, 5.2, 5.8, 12, cap=False), 'anthracite')
    add(tube(spline([(197, 552, 850), (197, 558, 836), (197, 560, 826), (197, 555, 822), (197, 550, 829), (197, 549, 842)], 24), 7.5, 1.6, 10, A=np.array([[1., 0, 0]])), 'cuir'); add(box((197, 560.5, 856), (1, 0, 0), (0, .05, 1), (0, 1, 0), 15, 10, 2.4, 1), 'gris')
    return L

def build():
    L = shoe(); a = np.radians(22); p = Part('Baskets')
    def put(V, sg): x, d = V[:, 0]-197, V[:, 1]-560; X = 280+x*np.cos(a)-d*np.sin(a); Dd = 559+x*np.sin(a)+d*np.cos(a); return np.stack([X if sg > 0 else 395-X, Dd, V[:, 2]], 1)
    for sg in (1, -1):
        for g, m in L: V = put(np.asarray(g[0]), sg); p.add((V, g[1] if sg > 0 else [tuple(f[::-1]) for f in g[1]], g[2]), m)
    p.build(33)
