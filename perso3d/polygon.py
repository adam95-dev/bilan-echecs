"""Test point-dans-polygone vectorise (evite la dependance matplotlib)."""
import numpy as np
def inside(poly, pts):
    x, y = pts[:, 0], pts[:, 1]; r = np.zeros(len(pts), bool); a = poly; b = np.roll(poly, -1, 0)
    for (x0, y0), (x1, y1) in zip(a, b):
        c = (y0 > y) != (y1 > y)
        if y0 != y1: r ^= c & (x < (x1-x0)*(y-y0)/(y1-y0)+x0)
    return r
