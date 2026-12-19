#!/usr/bin/env python3
"""Choisit la partie et le son du jour d'après history.json.

    python3 pipeline/choose.py            # affiche :  <fiche de partie> <id du son>

Partie : la première de games/programme.txt pas encore publiée (puis toute autre fiche jamais utilisée).
Son : le moins utilisé récemment, jamais le même que la veille.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    hist = json.load(open(ROOT / 'history.json'))['posts']
    used = {p['game'] for p in hist}
    order = [l.split('#')[0].strip() for l in open(ROOT / 'games' / 'programme.txt', encoding='utf-8')]
    order = [g for g in order if g] + sorted(p.stem for p in (ROOT / 'games').glob('*.json'))
    game = next((g for g in order if g not in used and (ROOT / 'games' / f'{g}.json').exists()), None)
    sounds = [s['id'] for s in json.load(open(ROOT / 'sounds' / 'sounds.json'))['sounds']]
    last_use = {s: max((i for i, p in enumerate(hist) if p['sound'] == s), default=-1) for s in sounds}
    cand = [s for s in sounds if not hist or s != hist[-1]['sound']] or sounds
    sound = min(cand, key=lambda s: last_use[s])
    print(f"games/{game}.json" if game else 'AUCUNE', sound)


if __name__ == '__main__':
    main()
