#!/bin/bash
# planche 4 vues : planche.sh TAG PARTS H SPP [options build]
cd "$(dirname "$0")"; PY=${PY:-python3}; T=$1; P=$2; H=$3; N=$4; shift 4
$PY build.py --parts $P --tag $T --h $H --spp $N "$@" 2>&1 | grep -E "IoU|Error|error|line|total|tris"
rm -f renders/${T}_face.png renders/${T}_profil.png renders/${T}_34.png renders/${T}_dos.png
