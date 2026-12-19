#!/usr/bin/env python3
"""Mixage : extrait de musique + sons Chess.com + effets synthétisés, d'après engine/timeline.json.

    python3 pipeline/mix.py <sortie.wav> [gain musique, 0 = sans musique]
"""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf
from scipy import signal
from scipy.ndimage import maximum_filter1d

ROOT = Path(__file__).resolve().parents[1]
SR = 44100
TL = json.load(open(ROOT / 'engine' / 'timeline.json'))
MUS_IN, DUR, TS = TL['musicIn'], TL['duration'], TL['tapeStop']
n = int(round(DUR * SR))
out = np.zeros((n + SR, 2))
rng = np.random.default_rng(3)

# ---- musique : même niveau moyen pour tous les sons, puis arrêt de bande synchronisé avec l'image
ref, sr = sf.read(TL['soundWav']); assert sr == SR
if ref.ndim == 1: ref = np.stack([ref, ref], 1)
src = ref[int(MUS_IN * SR):]
seg = src[:int(TS * SR)]
src = src * (10 ** (-18.75 / 20) / (np.sqrt((seg ** 2).mean()) + 1e-9))
tt = np.arange(n) / SR
pos = np.where(tt <= TS, tt, TS + np.minimum(tt - TS, 0.45) - np.minimum(tt - TS, 0.45) ** 2 / 0.9)
music = np.stack([np.interp(pos * SR, np.arange(len(src)), src[:, c]) for c in range(2)], 1)
music *= np.clip((TS + 0.45 - tt) / 0.2, 0, 1)[:, None]
fade = np.linspace(0, 1, int(0.004 * SR)); music[:len(fade)] *= fade[:, None]
out[:n] += music * float(sys.argv[2] if len(sys.argv) > 2 else 1.0)


def load(name):
    x, s = sf.read(ROOT / 'engine' / 'sfx' / f'{name}.wav'); assert s == SR
    e = np.abs(x); k = int(np.argmax(e > e.max() * 0.08))   # début de l'attaque
    return x, k
SND = {k: load(k) for k in ['move-self', 'move-opponent', 'capture', 'move-check', 'castle', 'promote', 'game-end', 'game-start']}


def place(x, t, gain=1.0, onset=0):
    i = int(round(t * SR)) - onset
    if x.ndim == 1: x = np.stack([x, x], 1)
    if i < 0: x = x[-i:]; i = 0
    j = min(len(out), i + len(x)); out[i:j] += x[:j - i] * gain


def chess(name, t, gain):
    x, k = SND[name]; place(x, t, gain, k)


def noise(nsec): return rng.standard_normal(int(nsec * SR))
def env_ad(nsamp, a, d):
    t = np.arange(nsamp) / SR; return np.minimum(1, t / max(a, 1e-4)) * np.exp(-np.maximum(0, t - a) / d)


def whoosh(t_end, length, gain):
    N = int(length * SR); x = noise(length); y = np.zeros(N); fc = np.geomspace(300, 4200, N); B = 512
    for s in range(0, N, B):
        f = fc[min(s + B // 2, N - 1)]
        b, a = signal.butter(2, [f * 0.6 / (SR / 2), min(0.99, f * 1.6 / (SR / 2))], 'band')
        y[s:s + B] = signal.lfilter(b, a, x[max(0, s - 2048):s + B])[-len(y[s:s + B]):]
    y = y * np.linspace(0, 1, N) ** 2.2; y /= np.abs(y).max() + 1e-9
    place(np.stack([y * np.linspace(1.0, 0.6, N), y * np.linspace(0.6, 1.0, N)], 1), t_end - length, gain)


def boom(t, gain, f0=95, f1=38, dur=0.9):
    N = int(dur * SR); tt = np.arange(N) / SR
    f = f1 + (f0 - f1) * np.exp(-tt * 9); ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * env_ad(N, 0.003, 0.28)
    b, a = signal.butter(2, 2500 / (SR / 2)); nb = signal.lfilter(b, a, noise(dur)) * env_ad(N, 0.001, 0.05) * 0.5
    place(np.tanh((x + nb) * 1.6), t, gain)


def shimmer(t, gain):
    N = int(1.2 * SR); tt = np.arange(N) / SR; y = np.zeros(N)
    for i, f in enumerate([1568, 2093, 2637, 3136, 4186]):
        y += np.sin(2 * np.pi * f * tt + i) * env_ad(N, 0.004 + i * 0.02, 0.35) * (0.9 ** i)
    y /= np.abs(y).max(); place(np.stack([y, np.roll(y, 300)], 1), t, gain)


def crumble(t, gain):
    N = int(0.45 * SR); y = noise(0.45)
    b, a = signal.butter(2, [900 / (SR / 2), 7000 / (SR / 2)], 'band'); y = signal.lfilter(b, a, y)
    grains = np.zeros(N)
    for _ in range(26):
        p = int(abs(rng.normal(0, 0.12)) * SR); w = int(0.004 * SR)
        if p + w < N: grains[p:p + w] += rng.uniform(0.3, 1)
    y = y * signal.lfilter([1], [1, -0.985], grains) * env_ad(N, 0.001, 0.2)
    y /= np.abs(y).max() + 1e-9; place(np.stack([y, np.roll(y, 120)], 1), t, gain)


G = 1.9  # niveau des sons Chess.com par rapport à la musique
if TL.get('portrait'): boom(0.012, 0.30, 85, 36, 0.8)          # apparition du portrait
chess('game-start', TL['beat0'] - 0.01, 0.5 * G)                 # titre
boom(TL['beat0'], 0.18, 80, 36, 0.6)
whoosh(TL['introEnd'] + 0.3, 0.5, 0.08)
SOUND = {'check': 'move-check', 'capture': 'capture', 'castle': 'castle', 'self': 'move-self', 'opp': 'move-opponent'}
for m in TL['moves']:
    t = m['t']
    chess('promote' if m.get('promo') and not m['check'] else SOUND[m['sound']], t, 0.95 * G)
    if m['captured']: crumble(t + 0.01, 0.10)
    if m['hero'] >= 0.8:
        whoosh(t, 0.75 if m['gapBefore'] >= 2 else 0.42, 0.16)
        boom(t, 0.42); shimmer(t + 0.03, 0.05)
    elif m['check']:
        boom(t, 0.18, 70, 35, 0.5)
if TL.get('threat'):
    boom(TL['threat']['t'], 0.22, 70, 34, 0.7); whoosh(TL['threat']['t'], 0.4, 0.07)
chess('game-end', TL['outroTextT'], 0.9 * G)
boom(TL['outroTextT'], 0.2, 75, 35, 0.7)
out = out[:n]

# limiteur crête (anticipation 5 ms, relâchement 120 ms)
thr = 0.93; la = int(0.005 * SR)
pe = maximum_filter1d(np.abs(out).max(1), size=2 * la + 1)
g = np.minimum(1.0, thr / np.maximum(pe, 1e-9))
rel = np.exp(-1 / (0.12 * SR)); gs = np.empty_like(g); cur = 1.0
for i in range(len(g)):
    cur = g[i] if g[i] < cur else g[i] + (cur - g[i]) * rel
    gs[i] = cur
out = out * gs[:, None]
sf.write(sys.argv[1], out.astype(np.float32), SR)
print(f'mix {sys.argv[1]} : {len(out) / SR:.2f} s, crête {np.abs(out).max():.2f}')
