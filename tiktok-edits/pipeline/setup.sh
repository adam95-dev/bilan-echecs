#!/usr/bin/env bash
# Prépare l'environnement (sans danger si relancé) : dépendances, pièces 3D, polices, sons Chess.com.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -c "import chess, librosa, soundfile, scipy, skimage, PIL, matplotlib" 2>/dev/null \
  || pip install -q chess librosa soundfile scipy scikit-image pillow matplotlib
command -v ffmpeg >/dev/null || { apt-get update -qq && apt-get install -y -qq ffmpeg; }
cd engine
[ -d node_modules/three ] || npm ci --silent --no-audit --no-fund
mkdir -p assets/fonts sfx
cp node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2 assets/fonts/anton.woff2
for w in 700 800 900; do cp node_modules/@fontsource/montserrat/files/montserrat-latin-$w-normal.woff2 assets/fonts/mont$w.woff2; done
[ -f assets/pieces/shapes.json ] || { node prep_pieces.js && python3 contours.py > /dev/null; }
for s in move-self move-opponent capture move-check castle promote game-end game-start; do
  [ -f sfx/$s.wav ] && continue
  curl -sSfL -o sfx/$s.mp3 "https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/$s.mp3"
  ffmpeg -v error -y -i sfx/$s.mp3 -ac 1 -ar 44100 sfx/$s.wav && rm sfx/$s.mp3
done
echo "environnement prêt"
