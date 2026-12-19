#!/usr/bin/env python3
"""Sons : décodage en WAV et choix automatique du passage dynamique.

    python3 pipeline/sound.py <id>          # analyse le son <id> de sounds/sounds.json
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np, soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / 'work'
SR = 44100


def sound_spec(sid):
    for s in json.load(open(ROOT / 'sounds' / 'sounds.json'))['sounds']:
        if s['id'] == sid: return s
    raise SystemExit(f'son inconnu : {sid}')


def wav_path(spec):
    """Décode le fichier du son (m4a, mp3, mp4…) en WAV stéréo 44,1 kHz, en cache dans work/."""
    WORK.mkdir(exist_ok=True)
    out = WORK / f"sound_{spec['id']}.wav"
    src = ROOT / 'sounds' / spec['file']
    if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-vn', '-ac', '2', '-ar', str(SR),
                        '-c:a', 'pcm_s16le', str(out)], check=True)
    return out


def find_segment(path, length=28.5):
    """Cherche le début du passage le plus énergique (idéalement juste sur un « drop »).
    Renvoie (début en s, explication)."""
    x, sr = sf.read(path)
    if x.ndim > 1: x = x.mean(1)
    dur = len(x) / sr
    if dur <= length + 0.5: return 0.0, 'son plus court que la vidéo : début du fichier'
    hop = int(0.05 * sr)
    lo = signal.sosfiltfilt(signal.butter(4, 150 / (sr / 2), 'low', output='sos'), x)
    def rms(y):
        n = len(y) // hop; y = y[:n * hop].reshape(n, hop); return np.sqrt((y ** 2).mean(1)) + 1e-9
    e_all, e_lo = 20 * np.log10(rms(x)), 20 * np.log10(rms(lo))
    e = 0.5 * e_all + 0.5 * e_lo
    t = np.arange(len(e)) * hop / sr
    med = np.median(e)
    best = None
    for i in range(len(e)):
        s = t[i]
        if s + length > dur - 0.2: break
        win = e[i:i + int(length / 0.05)]
        energy = win.mean() - med                                   # passage fort
        dips = (win < med - 8).mean()                               # creux (pauses, breakdowns)
        before = e[max(0, i - 30):i].mean() if i > 5 else e[i]
        rise = max(0, e[i:i + 10].mean() - before)                  # montée brutale = drop
        score = energy - 25 * dips + 0.6 * min(rise, 15)
        if best is None or score > best[0]: best = (score, s, energy, dips, rise)
    _, s, energy, dips, rise = best
    # se caler sur l'attaque juste avant
    k = int(s * sr); w = x[max(0, k - int(0.15 * sr)): k + int(0.1 * sr)]
    if len(w):
        env = np.abs(signal.hilbert(w)); j = np.argmax(env > 0.5 * env.max())
        s = max(0.0, (max(0, k - int(0.15 * sr)) + j) / sr - 0.02)
    return round(float(s), 3), f'énergie {energy:+.1f} dB, creux {dips:.0%}, montée {rise:.1f} dB'


if __name__ == '__main__':
    spec = sound_spec(sys.argv[1])
    p = wav_path(spec)
    s, why = find_segment(p, float(sys.argv[2]) if len(sys.argv) > 2 else 28.5)
    print(f"{spec['id']}: passage conseillé à partir de {s} s ({why}); début enregistré : {spec.get('start')}")
