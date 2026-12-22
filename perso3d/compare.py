"""IoU silhouette fiche / modele (OpenCV). usage: python compare.py TAG [ymin ymax]
   Sans bornes : normalisation par la hauteur (bbox) + recalage horizontal. Avec bornes : bande de lignes (etapes partielles)."""
import cv2, numpy as np, sys, os, json
D = os.path.dirname(os.path.abspath(__file__)); H = 900
BOX = {'front': (17, 30), 'side': (17, 392), 'back': (17, 598)}; CEN = {'front': 197, 'side': 490, 'back': 762.5}
def norm(m):
    ys = np.where(m.any(1))[0]; m = m[ys[0]:ys[-1]+1]; s = H/len(m); m = cv2.resize(m.astype('uint8')*255, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)[:H] > 127
    o = np.zeros((H, 700), bool); xs = np.where(m.any(0))[0]; c = int(round((xs[0]+xs[-1])/2)); x0 = 350-c; a = max(0, -x0); w = min(m.shape[1]-a, 700-max(0, x0)); o[:m.shape[0], max(0, x0):max(0, x0)+w] = m[:, a:a+w]; return o
iou = lambda a, b: (a & b).sum()/(a | b).sum()
def run(tag, y0=None, y1=None):
    res = {}; pan = []
    for v in BOX:
        ref = cv2.imread(f'{D}/ref/mask_{v}.png', 0) > 127; mod = cv2.imread(f'{D}/renders/sil_{tag}_{v}.png', -1)[..., 3] > 127
        if y0 is None:
            a, b = norm(ref), norm(mod); k = max(range(-30, 31), key=lambda k: iou(a, np.roll(b, k, 1))); b = np.roll(b, k, 1)
        else:
            mod = cv2.resize(mod.astype('uint8')*255, (400, 940), interpolation=cv2.INTER_AREA) > 127; a = np.zeros((940, 400), bool); by, bx = BOX[v]; x = int(round(bx-CEN[v]+200)); a[by-10:by-10+ref.shape[0], x:x+ref.shape[1]] = ref
            a, b = a[y0-10:y1-10], mod[y0-10:y1-10]
        res[v] = round(float(iou(a, b)), 4); im = np.full(a.shape+(3,), 255, 'uint8'); im[a & b] = (170, 170, 170); im[a & ~b] = (40, 40, 230); im[b & ~a] = (230, 90, 30)
        cv2.putText(im, f'{v} {res[v]:.3f}', (5, 22), 0, .6, (0, 0, 0), 2); pan.append(im)
    cv2.imwrite(f'{D}/renders/recouvrement_{tag}.png', np.hstack(pan)); print('IoU', tag, res); json.dump(res, open(f'{D}/renders/score_{tag}.json', 'w')); return res
if __name__ == '__main__': run(sys.argv[1], *map(int, sys.argv[2:4]))
