#!/usr/bin/env python3
"""Détoure le joueur sur une photo et en fait un portrait noir et blanc en haute définition.

    python3 pipeline/cutout.py <photo.jpg> portraits/<nom>.png

Utilise deux modèles rembg (u2net_human_seg et isnet-general-use, téléchargés depuis GitHub au premier
lancement) et agrandit l'image avec EDSR x4 si elle est petite.
Dépendances : pip install rembg onnxruntime "opencv-contrib-python-headless<5"
"""
import sys, urllib.request
from pathlib import Path
import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
from rembg import remove, new_session

ROOT = Path(__file__).resolve().parents[1]
EDSR_URL = 'https://raw.githubusercontent.com/Saafke/EDSR_Tensorflow/master/models/EDSR_x4.pb'


def main(src, dst):
    im = Image.open(src).convert('RGB')
    alphas = [np.asarray(remove(im, session=new_session(n)))[..., 3].astype(np.float32) / 255
              for n in ('u2net_human_seg', 'isnet-general-use')]
    a = np.clip((np.minimum(*alphas) - 0.25) / 0.5, 0, 1)
    lab, n = ndi.label(a > 0.1)
    if n > 1:
        keep = 1 + np.argmax(ndi.sum(np.ones_like(a), lab, range(1, n + 1)))
        a *= ndi.binary_dilation(lab == keep, iterations=3)
    ys, xs = np.where(a > 0.05)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgb = np.asarray(im, dtype=np.float32)[y0:y1, x0:x1][..., ::-1]
    a = a[y0:y1, x0:x1]
    H, W = a.shape
    a *= np.clip((1 - np.arange(H)[:, None] / H) / 0.18, 0, 1) ** 1.2          # fondu en bas
    a = np.minimum(a, 0.35 * a + 0.65 * ndi.grey_erosion(a, size=(3, 3)))     # retire le liseré clair
    inner = a > 0.85                                                           # couleurs de bord « décontaminées »
    idx = ndi.distance_transform_edt(~inner, return_distances=False, return_indices=True)
    w = np.clip((a - 0.2) / 0.65, 0, 1)[..., None]
    rgb = np.clip(rgb * w + rgb[idx[0], idx[1]] * (1 - w), 0, 255).astype(np.uint8)
    k = 1
    if H < 700:                                                                # agrandissement x4
        model = ROOT / 'work' / 'EDSR_x4.pb'; model.parent.mkdir(exist_ok=True)
        if not model.exists(): urllib.request.urlretrieve(EDSR_URL, model)
        sr = cv2.dnn_superres.DnnSuperResImpl_create(); sr.readModel(str(model)); sr.setModel('edsr', 4)
        rgb = sr.upsample(rgb); k = 4
    au = np.clip(cv2.GaussianBlur(cv2.resize(a, (W * k, H * k), interpolation=cv2.INTER_CUBIC), (0, 0), 0.3 * k), 0, 1)
    g = cv2.cvtColor(rgb, cv2.COLOR_BGR2GRAY).astype(np.float32)
    lo, hi = np.percentile(g[au > 0.9], [1, 99.5])
    g = np.clip((g - lo) / (hi - lo), 0, 1) ** 0.95 * 255
    cv2.imwrite(str(dst), np.dstack([g, g, g, au * 255]).astype(np.uint8))
    print(f'portrait : {dst} ({W * k}×{H * k})')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
