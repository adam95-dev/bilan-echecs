"""Détection des pics de la musique et calage des coups dessus.
Usage : from beatsync import Peaks ; P = Peaks('son.wav', music_in, dur) ; P.snap(t)"""
import numpy as np, soundfile as sf, librosa
from scipy import signal

class Peaks:
    def __init__(self, path, music_in, dur, hop=128):
        x, sr = sf.read(path)
        if x.ndim > 1: x = x.mean(1)
        x = x[int(music_in * sr): int((music_in + dur) * sr)]
        on = librosa.onset.onset_strength(y=x, sr=sr, hop_length=hop, n_fft=1024)
        lo = signal.sosfiltfilt(signal.butter(4, 150 / (sr / 2), 'low', output='sos'), x)
        onl = librosa.onset.onset_strength(y=lo, sr=sr, hop_length=hop, n_fft=2048)
        n = min(len(on), len(onl))
        env = on[:n] / np.percentile(on, 99) + 0.8 * onl[:n] / np.percentile(onl, 99)
        self.t = librosa.frames_to_time(np.arange(n), sr=sr, hop_length=hop)
        self.env = env
        # pics locaux (au moins 120 ms d'écart)
        idx, _ = signal.find_peaks(env, distance=int(0.12 * sr / hop), prominence=0.15)
        # position exacte de l'attaque : début de la montée juste avant le pic
        self.peaks = []
        for i in idx:
            j = i
            while j > 0 and env[j - 1] < env[j] and env[i] - env[j - 1] < 0.85 * env[i]: j -= 1
            self.peaks.append((float(self.t[i]), float(env[i])))
        self.peaks = np.array(self.peaks)

    def snap(self, t, win=0.26, lead=0.012, min_strength=0.0):
        """Renvoie l'instant d'atterrissage calé sur le pic le plus fort autour de t (un poil avant le pic)."""
        p = self.peaks
        m = (np.abs(p[:, 0] - t) <= win) & (p[:, 1] >= min_strength)
        if not m.any(): return round(t, 4), 0.0
        c = p[m]
        # le plus fort, avec une légère préférence pour le plus proche
        score = c[:, 1] - 0.6 * np.abs(c[:, 0] - t)
        k = np.argmax(score)
        return round(float(c[k, 0] - lead), 4), float(c[k, 1])


def assign(P, planned, weights, min_gap, win=0.3, lam=1.5, lead=0.012, min_strength=0.55):
    """Place chaque coup sur un pic : ordre conservé, écart minimal respecté,
    somme (poids × force du pic) maximale, avec une pénalité si on s'éloigne du plan."""
    cands = []
    for tp in planned:
        m = (np.abs(P.peaks[:, 0] - tp) <= win) & (P.peaks[:, 1] >= min_strength)
        c = [(float(a), float(b)) for a, b in P.peaks[m]] + [(float(tp), 0.0)]   # repli : l'instant prévu
        cands.append(c)
    n = len(planned)
    best = [[-1e9] * len(c) for c in cands]; back = [[-1] * len(c) for c in cands]
    for j, (t, s) in enumerate(cands[0]):
        best[0][j] = weights[0] * s - lam * abs(t - planned[0])
    for i in range(1, n):
        for j, (t, s) in enumerate(cands[i]):
            sc = weights[i] * s - lam * abs(t - planned[i])
            for k, (t2, _) in enumerate(cands[i - 1]):
                if t - t2 >= min_gap[i] and best[i - 1][k] + sc > best[i][j]:
                    best[i][j] = best[i - 1][k] + sc; back[i][j] = k
    j = int(np.argmax(best[-1])); out = [None] * n
    for i in range(n - 1, -1, -1):
        t, s = cands[i][j]; out[i] = (round(t - lead, 4), s); j = back[i][j]
    return out
