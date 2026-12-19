#!/usr/bin/env bash
# Met la vidéo du jour à disposition du PC : un seul commit sur la branche claude/tiktok-du-jour,
# remplacé chaque jour (la veille disparaît, le dépôt ne grossit pas).
#   bash pipeline/publish.sh out/<date>_<partie>
# Le PC la télécharge ensuite ici (pas besoin de compte GitHub) :
#   https://raw.githubusercontent.com/adam95-dev/bilan-echecs/refs/heads/claude/tiktok-du-jour/video.mp4
set -euo pipefail
BASE="$1"; BRANCH=claude/tiktok-du-jour
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE="$(git -C "$ROOT" remote get-url origin)"
for f in "$BASE.mp4" "$BASE.txt" "$BASE.json"; do [ -f "$f" ] || { echo "manque $f"; exit 1; }; done
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cp "$BASE.mp4" "$TMP/video.mp4"; cp "$BASE.txt" "$TMP/description.txt"; cp "$BASE.json" "$TMP/infos.json"
cat > "$TMP/LISEZMOI.md" <<TXT
Vidéo TikTok du jour, générée automatiquement par tiktok-edits (branche claude/fervent-pasteur-7slqhm).
Cette branche ne contient qu'un commit, remplacé chaque jour.
TXT
cd "$TMP"
git init -q -b "$BRANCH"
git add -A
git commit -q -m "Vidéo TikTok du jour : $(basename "$BASE")"
for i in 1 2 3 4; do
  if git push -q --force "$REMOTE" "$BRANCH:$BRANCH"; then break; fi
  [ "$i" = 4 ] && { echo "échec du push"; exit 1; }; sleep $((2 ** i))
done
echo "publié : https://raw.githubusercontent.com/adam95-dev/bilan-echecs/refs/heads/$BRANCH/video.mp4"
