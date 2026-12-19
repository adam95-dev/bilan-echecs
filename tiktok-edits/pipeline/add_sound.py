#!/usr/bin/env python3
"""Ajoute un son à la banque (sounds/ + sounds.json) à partir d'un mp3, m4a, wav ou d'une vidéo (enregistrement d'écran TikTok).

    python3 pipeline/add_sound.py <fichier> <id> "<titre exact du son TikTok>" [--start 12.3] [--end 45.0]

Sans --start, le passage le plus dynamique est choisi automatiquement (à vérifier à l'oreille sur l'aperçu).
"""
import argparse, json, subprocess, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from sound import wav_path, find_segment

ROOT = Path(__file__).resolve().parents[1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('id'); ap.add_argument('title')
    ap.add_argument('--start', type=float); ap.add_argument('--end', type=float)
    ap.add_argument('--notes', default='')
    a = ap.parse_args()
    dst = ROOT / 'sounds' / f'{a.id}.m4a'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', a.src, '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '160k', str(dst)], check=True)
    spec = dict(id=a.id, title=a.title, file=dst.name)
    if a.end is not None: spec['end'] = a.end
    if a.start is None:
        start, why = find_segment(str(wav_path(spec)), 28.5)
        print(f'passage choisi automatiquement : {start} s ({why})')
        a.start = start
    spec['start'] = round(a.start, 2)
    spec['notes'] = a.notes
    spec['added'] = __import__('datetime').date.today().isoformat()
    path = ROOT / 'sounds' / 'sounds.json'
    bank = json.load(open(path))
    bank['sounds'] = [s for s in bank['sounds'] if s['id'] != a.id] + [spec]
    json.dump(bank, open(path, 'w'), indent=1, ensure_ascii=False)
    print('ajouté :', spec)


if __name__ == '__main__':
    main()
