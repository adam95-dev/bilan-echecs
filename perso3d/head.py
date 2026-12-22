"""Etape 1 : tete, visage peint (texture projetee de face), oreilles, cheveux boucles en meches epaisses."""
import numpy as np, cv2, os
from math import pi
from common import *
HX = 195.0
def cu(X, Y): return HX+(X-1069)*.542, 22+(Y-15)*.542      # gros plan de la fiche -> coordonnees vue de face

def paint():
    K = 32; W, H = 68*K, 70*K; im = np.full((H, W, 3), (214, 176, 160), float)
    def px(p): p = np.asarray(p, float); x, y = cu(p[..., 0], p[..., 1]); return np.stack([(x-161)*K, (y-60)*K], -1)
    def curve(p, n=60): p = np.asarray(p, float); return px(spline(p, n))
    def blend(poly, col, a=1., blur=0):
        nonlocal im
        m = np.zeros((H, W), 'f4'); cv2.fillPoly(m, [np.round(poly*16).astype(np.int32)], 1., cv2.LINE_AA, 4) if False else cv2.fillPoly(m, [np.round(poly).astype(np.int32)], 1.)
        m = cv2.GaussianBlur(m, (0, 0), max(blur, 1.2)); im = im*(1-m[..., None]*a)+np.array(col, float)*m[..., None]*a
    def stroke(p, w, col, a=1.):      # trait a largeur variable
        C = curve(p); w = np.interp(np.linspace(0, 1, len(C)), np.linspace(0, 1, len(w)), w)*K*.542/2; T = unit(np.gradient(C, axis=0)); N = np.stack([-T[:, 1], T[:, 0]], 1)
        blend(np.r_[C+N*w[:, None], (C-N*w[:, None])[::-1]], col, a)
    # ombres douces : frange, sous la levre, ailes du nez
    blend(px([(1000, 95), (1138, 95), (1138, 122), (1110, 128), (1069, 140), (1028, 128), (1000, 122)]), (150, 108, 102), .55, 60)
    for sg in (-1, 1):
        f = lambda pts: np.array([(1069+sg*(x-1069), y) for x, y in pts], float)
        up = [(1083.5, 143), (1088, 137.5), (1096, 133.8), (1105, 133.6), (1112, 137)]; lo = [(1112, 137), (1109, 143), (1101, 146.8), (1092, 146.4), (1083.5, 143)]
        eye = np.r_[curve(f(up)), curve(f(lo))]
        blend(curve(f([(1082, 140), (1090, 128), (1104, 126), (1116, 134), (1108, 140), (1095, 136), (1082, 140)])), (160, 112, 104), .5, 14)
        keep = im.copy(); blend(eye, (222, 217, 220))
        c = px(f([(1097.5, 140)]))[0]; rx, ry = 8.3*K*.542, 9.6*K*.542; yy, xx = np.mgrid[0:H, 0:W]; r = np.hypot((xx-c[0])/rx, (yy-c[1])/ry); g = np.clip((yy-c[1])/ry*.5+.5, 0, 1)
        iris = np.array([38, 36, 42])*(1-g[..., None])+np.array([128, 126, 140])*g[..., None]; ang = np.arctan2(yy-c[1], xx-c[0]); iris = iris*(1+.10*np.sin(ang*26)[..., None]*(r[..., None] > .45))
        iris = np.where(r[..., None] > .84, np.array([24, 21, 26]), iris); iris = np.where(r[..., None] < .42, np.array([14, 12, 16]), iris)
        m = np.clip((1-r)*30, 0, 1)[..., None]; im = im*(1-m)+iris*m
        h = np.hypot((xx-c[0]-sg*-2.2*K*.5)/(1.9*K*.542), (yy-c[1]+4.3*K*.542)/(2.3*K*.542)); m = np.clip((1-h)*8, 0, 1)[..., None]; im = im*(1-m)+np.array([245, 244, 248])*m
        h = np.hypot((xx-c[0]-sg*3*K*.5)/(1.2*K*.542), (yy-c[1]-4.6*K*.542)/(1.2*K*.542)); m = np.clip((1-h)*8, 0, 1)[..., None]*.6; im = im*(1-m)+np.array([200, 200, 212])*m
        # ombre de paupiere sur le blanc puis masque a la forme de l'oeil
        blend(curve(f([(1083, 142), (1090, 133), (1104, 131), (1113, 137), (1104, 137.5), (1092, 139), (1083, 142)])), (60, 50, 58), .55, 5)
        M = np.zeros((H, W), 'f4'); cv2.fillPoly(M, [np.round(eye).astype(np.int32)], 1.); M = cv2.GaussianBlur(M, (0, 0), 1.5)[..., None]; im = keep*(1-M)+im*M
        stroke(f([(1082.5, 143.5), (1088, 137.2), (1096, 133), (1105, 132.6), (1113, 136.4), (1117.5, 135.5)]), [.8, 2.2, 3.2, 3.8, 3.6, .4], (22, 17, 21))
        stroke(f([(1112.5, 137), (1109, 143.4), (1101, 147.4), (1094, 147.4)]), [1.8, 1.3, .8, .2], (48, 34, 38))
        stroke(f([(1087, 131), (1097, 127), (1108, 128)]), [.3, 1., .4], (110, 72, 70), .8)
        stroke(f([(1080, 136), (1087, 129), (1098, 122.5), (1110, 121.5), (1119, 126)]), [3.4, 4.4, 4.2, 3., .5], (32, 25, 29))
    stroke([(1067, 153), (1067.5, 160), (1066, 166)], [.2, .8, .5], (150, 102, 94), .8); blend(curve([(1066.5, 164), (1069.5, 167.5), (1068, 169.5), (1066, 167.5)]), (110, 70, 68), .85)
    blend(curve([(1073, 166), (1075, 168), (1073, 169)]), (150, 100, 95), .5, 3)
    stroke([(1059.5, 183.6), (1064, 182), (1071, 181.4), (1078, 181.7), (1083, 183.2)], [.7, 1.5, 1., 1.4, .5], (92, 54, 54))
    blend(curve([(1062, 183), (1071, 182), (1080, 183), (1071, 186.5)]), (196, 142, 132), .5, 10); stroke([(1067, 189), (1071, 189.8), (1075, 189)], [.2, 1.2, .2], (176, 130, 120), .7)
    cv2.imwrite(os.path.join(TEX, 'visage.png'), np.clip(im, 0, 255).astype('uint8')[..., ::-1])

def skull():
    r = [(35, 192, 198, 482, 490, 2), (38, 182, 208, 468, 502, 2), (46, 171, 219, 456, 513, 2), (57, 165, 225, 449.5, 518, 2.1), (72, 165, 225, 447, 520, 2.2), (84, 166, 224, 447, 519, 2.3), (92, 167, 223, 447.6, 516, 2.35),
         (99, 168.5, 221.5, 448, 511, 2.3), (106, 172, 218, 449, 508, 2.2), (112, 177, 213, 450.5, 500, 2.1), (117, 182, 208, 452, 490, 2.05), (121, 186.5, 203.5, 453.2, 480, 2), (124, 190.5, 199.5, 455, 470, 2), (125.2, 193.5, 196.5, 458, 464, 2)]
    def bump(th, y):
        x = 28*np.sin(th); f = np.cos(th) > 0; g = lambda s, c, a: np.exp(-((x-c)/s)**2)*a
        nose = np.interp(y, [84, 90, 98, 102.5, 104.5, 107.5], [0, 1.0, 3.6, 6.4, 5.2, 0])*np.exp(-(x/np.interp(y, [84, 103], [2.6, 3.0]))**2)
        lip = 1.1*np.exp(-((y-110.3)/1.6)**2)*g(6, 0, 1)+1.1*np.exp(-((y-115)/1.9)**2)*g(5, 0, 1)-.6*np.exp(-((y-112.6)/.9)**2)*g(6, 0, 1)
        eye = -1.9*np.exp(-((y-89)/6)**2)*(g(8, 15, 1)+g(8, -15, 1)); chin = .9*np.exp(-((y-121)/3)**2)*g(5, 0, 1)
        return np.where(f, nose+lip+eye+chin, 0)
    V, F, UV = loft(r, 160, .8, bump, smooth=1.2); u = np.clip((V[:, 0]-161)/68, .02, .98); back = V[:, 1] > 492
    UV = np.stack([np.where(back, np.where(u < .5, .02, .98), u), 1-(np.clip(V[:, 2], 62, 129)-60)/70], 1); return V, F, UV

def ear(sg):
    n, m = 22, 12; t = np.linspace(0, 2*pi, n, endpoint=False); V = []
    for k in range(m):
        r = 1-k/(m-1)*.96; q = k/(m-1); lift = 2.4*np.exp(-((q-.16)/.13)**2)-2.6*np.exp(-((q-.55)/.22)**2)+.4
        hz = np.where(np.sin(t) > 0, 13.5, 12.)*r; wd = 6.8*r*(1+.18*np.sin(t+.3)); V.append(np.stack([np.full(n, 0)+lift+3.2+np.cos(t)*1.6*r, 497+np.cos(t)*wd-np.sin(t)*r*2.2, 91-np.sin(t)*hz], 1))
    b = V[0].copy(); b[:, 0] = -1.5; b[:, 1] = 495+(b[:, 1]-497)*.6; V = [b]+V; V = np.concatenate(V); V[:, 0] = HX+sg*(28.5+V[:, 0]*1.0); return V, grid_faces(m+1, n, True), np.full((len(V), 2), .02)

def shell(az, p, inf=1.):
    """Volume de la chevelure. az=0 face, p : 0 sommet, 1 equateur, >1 descend droit."""
    az = np.asarray(az, float); p = np.asarray(p, float); a = np.minimum(p, 1)*pi/2; dn = np.maximum(p-1, 0); fr = np.cos(az)
    rx = 46.; rd = np.where(fr > 0, 58., 47.); top = 45.; s = np.sin(a)**1.08*inf*(1-.22*dn**1.5)
    return np.stack([HX+rx*np.sin(az)*s, 484-rd*fr*s, 68-top*np.cos(a)*inf+dn*42], -1)

def hair(part):
    rg = np.random.default_rng(7)
    # calotte dense sous les meches
    az = np.linspace(0, 2*pi, 72, endpoint=False); rows = []
    fr = (np.cos(az)+1)/2; end = np.interp(np.cos(az), [-1, -.35, .1, .45, 1], [1.98, 1.75, 1.2, .9, .80])
    for t in np.linspace(.02, 1, 26):
        q = shell(az, t*end, .86); q += unit(q-[HX, 484, 72])*(1.6*np.sin(az*9+t*7)*np.sin(t*9))[:, None]; rows.append(q)
    q = rows[-1].copy(); rows.append(HX*np.array([1, 0, 0])+(q-[HX, 0, 0])*[.8, 1, 1]+[0, 0, -2]); rows[-1][:, 1] = 484+(rows[-1][:, 1]-484)*.8
    V = np.concatenate(rows); part.add((V, [f[::-1] for f in grid_faces(27, 72, True)], np.zeros((len(V), 2))), 'cheveux')
    O = np.array([HX, 484, 70.])
    def lock(az0, p0, L, w, inf=1., wave=.5, hook=2., lift=5., per=1., ph=None, th=.34, tip=.3, i0=.9, lean=0., hs=.55):
        """Meche tracee sur la coque : le cap ondule puis se referme en crochet (boucle en C)."""
        n = 28; t = np.linspace(0, 1, n); ph = rg.uniform(0, 2*pi) if ph is None else ph; ds = L/(n-1)
        hd = lean+wave*np.sin(ph+2*pi*per*t)+hook*np.clip((t-hs)/(1-hs), 0, 1)**1.4; az = az0; p = p0; Q = []
        for h in hd:
            Q.append((az, p)); az += ds*np.sin(h)/(50*max(np.sin(min(p, 1)*pi/2), .3)); p += ds*np.cos(h)/(72 if p < 1 else 42)
        Q = np.array(Q); C = shell(Q[:, 0], Q[:, 1], 1); R = unit(C-O)
        k = np.clip((t-hs)/(1-hs), 0, 1)**1.6; body = i0+(inf-i0)*np.sin(np.minimum(t*1.6, 1)*pi/2)
        C = O+(C-O)*body[:, None]+R*(lift*k+1.3*np.sin(ph*1.7+2*pi*per*t))[:, None]; C = gaussian_filter1d(C, 1.2, axis=0, mode='nearest')
        T = unit(np.gradient(C, axis=0)); Sd = unit(np.cross(R, T)); r = w/2*np.interp(t, [0, .12, .4, .75, 1], [.45, .85, 1, .72, tip])
        return part.add(tube(C, r, r*th+.45, 15, A=Sd, rib=.13), 'cheveux')
    J = lambda s: rg.normal()*s; sg = lambda: rg.choice([-1, 1])
    def ring(n, p0, L, w, inf, wave, hook, lift, amax=pi, **k):
        for i in range(n):
            a = -amax+(i+.5+rg.uniform(-.3, .3))*2*amax/n+pi; c = np.cos(a)
            l = L(c) if callable(L) else L; lock(a, p0+J(.03), l*rg.uniform(.88, 1.12), w*rg.uniform(.85, 1.15), inf+J(.015), wave*rg.uniform(.6, 1.3), sg()*hook*rg.uniform(.7, 1.3), lift*rg.uniform(.5, 1.4), rg.uniform(.7, 1.2), **k)
    ring(40, .40, lambda c: np.interp(c, [-1, -.3, .3, .8], [84, 78, 60, 42]), 12, .95, .5, 1.6, 3, amax=pi-.62)
    ring(34, .55, lambda c: np.interp(c, [-1, 0, .8], [62, 54, 34]), 12, 1.0, .7, 2.6, 6, amax=pi-.72)
    ring(32, .35, lambda c: np.interp(c, [-1, 0, .8], [62, 56, 40]), 13, 1.02, .6, 2.4, 6, amax=pi-.6)
    # tempes (devant l'oreille) et nuque
    for s_ in (-1, 1):
        for a, L, w in ((.78, 62, 10), (.95, 66, 11), (1.12, 74, 11), (1.3, 74, 11), (1.5, 72, 11), (1.75, 76, 11)):
            lock(s_*a, .38, L, w, .93, .3, s_*rg.uniform(.6, 1.6), rg.uniform(0, 3), .8, tip=.2)
            lock(s_*(a+.07), .62, L-22, w, .98, .4, -s_*rg.uniform(.8, 2.), rg.uniform(1, 4), .9, tip=.25)
    for a in np.linspace(pi-1.25, pi+1.25, 17): lock(a, .95, rg.uniform(46, 58), 10, .90, .5, sg()*rg.uniform(.8, 2.2), rg.uniform(1, 6), 1., tip=.25)
    for a in np.linspace(pi-1.35, pi+1.35, 14): lock(a, .8, rg.uniform(44, 54), 11, .97, .6, sg()*rg.uniform(1.2, 2.6), rg.uniform(3, 7), 1., tip=.25)
    ring(28, .20, 54, 14, 1.03, .55, 2.2, 4.5); ring(20, .10, 44, 14, 1.03, .5, 1.9, 2.5); ring(13, .04, 34, 13, 1.03, .4, 1.6, 1.5)
    # frange : grosses meches qui tombent sur le front (cf. gros plan), pointes entre les yeux
    for x, ye, w, l in ((-29, 102, 11, .15), (-23, 95, 12, .1), (-17, 87.5, 13, .16), (-10, 88, 13, .28), (-3.5, 96, 12, .12), (4, 94, 11, -.14), (11, 85, 13, -.24), (18, 86.5, 13, -.14), (24, 94, 12, -.08), (30, 103, 11, -.15)):
        a = np.arcsin(np.clip(x/42, -1, 1)); L = 72*.88+(ye-68)
        lock(a-l*.55, .12, L, w, .945, .18, l*1.4, -.5, .8, ph=0, lean=l*.55, tip=.16, i0=.95, th=.28)
        lock(a-l*.8, .10, L*.84, w*.95, .99, .3, l*4, 1.5, .8, lean=l*.8, tip=.2, i0=.97)
    # boucles isolees qui depassent du contour (cf. fiche)
    for a, p, l in ((pi/2, .75, 30), (-pi/2, .7, 30), (pi/2+.4, 1.05, 26), (-pi/2-.3, 1.1, 26), (1.2, 1.15, 24), (-1.25, 1.2, 24), (pi/2, .4, 30), (-pi/2, .4, 30), (pi-.4, 1.0, 28), (pi+.5, .7, 28), (.3, .05, 26), (-.5, .05, 28), (2.2, .08, 24)):
        lock(a, p, l, 6, 1.02, .3, sg()*2.6, 9, .8, tip=.3)

def build():
    paint(); p = Part('Tete'); p.add(skull(), 'visage'); p.add(loft([(108, 180, 210, 468, 505, 2), (120, 180, 210, 466, 507, 2), (150, 177, 213, 466, 512, 2)], 64), 'peau')
    for s in (-1, 1): p.add(ear(s), 'peau'); p.add(buckle((HX+s*34, 495, 104.5), (0, 1, 0), (0, 0, 1), 3.6, 4.6, .9, bar=False, r=1.6), 'metal')
    p.build(60); h = Part('Cheveux'); hair(h); h.build(70)
