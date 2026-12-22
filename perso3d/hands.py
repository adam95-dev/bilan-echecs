"""Etape 3b : avant-bras, mains et gants mitaines a sangle (bras cote +x puis miroir)."""
import numpy as np
from common import *

def hand(add):
    A = np.array([(1., 0, 0)])
    add(loft([(345, 302, 322, 487, 511, 2), (370, 303.5, 324, 480, 506, 2), (398, 307, 325, 475, 497, 2)], 40, 3), 'peau')
    # paume gantee
    add(loft([(396, 306, 327, 474, 498, 2.2), (408, 306, 328, 473, 498, 2.2), (414, 307, 328, 473, 497, 2.2), (426, 306, 331, 467, 499, 2.3), (438, 307, 333, 465, 500, 2.4), (447, 309, 333, 466, 499, 2.4), (453, 312, 331, 469, 497, 2.3), (456, 316, 327, 476, 491, 2)], 72, 1.4, [facets([(396, .4, 9, 0), (410, .8, 9, .5), (420, .7, 9, 0), (436, .5, 8, .5), (456, 0, 8, 0)], 4, 15)], hem=(5, 0), hem_in=2), 'cuir')
    F = [(470.5, 1.0, 0), (478.5, 1.1, .5), (486.5, 1.03, .3), (494, .85, -.4)]
    for i, (d, L, o) in enumerate(F):
        C = spline([(323, d+(482-d)*.12, 442), (325, d, 453), (321.5+o, d-1, 453+13*L), (314+o, d-1.5, 453+21*L), (308+o, d-1, 453+25*L)], 26); r = np.interp(np.linspace(0, 1, 26), [0, .35, .6, .85, 1], [4.4, 4.2, 3.7, 3.4, 2.9])
        add(tube(C, r, r*.95, 12, cap=True), 'peau'); k = 13; add(tube(C[:k], r[:k]+.9, None, 12, cap=False), 'cuir'); add(tube(C[k-2:k+1], r[k-2:k+1]+1.15, None, 12, cap=False), 'cuir')
        n = unit([1, 0, -.25]); q = C[8]+n*5.0; add(rivet(q, n, 2.2, 1.6), 'cuir'); add(rivet(q+n*1.2, n, 1., .9), 'metal_sombre')
        e = C[-3]+unit([.75, 0, .5])*2.6; add(box(e, (0, 1, 0), unit(C[-1]-C[-4]), unit([.75, 0, -.6]), 3.4, 4.6, 1.2, .6, k=4), 'peau')
    C = spline([(319, 481, 419), (308, 465, 432), (303, 460, 445), (300.5, 459, 456), (301.5, 460.5, 466)], 24); r = np.interp(np.linspace(0, 1, 24), [0, .35, .7, 1], [6.5, 5.4, 4.1, 3.3]); add(tube(C, r, r*.92, 12), 'peau'); add(tube(C[1:15], r[1:15]+.9, None, 12, cap=False), 'cuir'); add(tube(C[12:15], r[12:15]+1.2, None, 12, cap=False), 'cuir')
    # sangle de poignet + boucle + plaque de dos de main
    add(loft([(393, 304.2, 328.6, 472.2, 499.8, 2.3), (405, 304.2, 329.6, 471.2, 499.8, 2.3)], 60, 1.5, hem=(3, 3), hem_in=1.6), 'sangle'); add(buckle((330.6, 483, 399), (0, 1, 0), (.08, 0, 1), 10, 14, 1.9), 'metal'); add(rivet((330, 492, 399), (1, .2, 0), 1., .8), 'metal')
    n = unit([1, -.05, -.12]); add(box((331.2, 484, 419), (0, 1, 0), (.1, 0, 1), n, 20, 11, 4, 1.4, .6), 'cuir'); add(box((332.6, 483, 432), (0, 1, 0), (.05, 0, 1), n, 22, 13, 3, 1.2, .6), 'anthracite')
    for d in (477, 491): add(rivet((333.6, d, 420), n, 1., .8), 'metal')

def put(p, sg, g, m):
    V = np.array(g[0], float); V[:, 0] -= 2.5*np.clip((V[:, 2]-345)/50, 0, 1); g = (V, g[1], g[2]); p.add(g if sg > 0 else mirror(g, 197.5), m)

def build():
    p = Part('Mains')
    for sg in (1, -1): hand(lambda g, m: put(p, sg, g, m))
    p.build(50)
