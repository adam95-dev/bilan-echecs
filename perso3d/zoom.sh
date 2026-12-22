#!/bin/bash
# zoom.sh TAG PARTS SPP az,x,y,z,dist ... -> renders/TAG_zooms.png
cd "$(dirname "$0")"; PY=${PY:-python3}; T=$1; P=$2; N=$3; shift 3; a=(); for z in "$@"; do a+=(--zoom=$z); done
$PY build.py --parts $P --tag $T --nosheet --spp $N "${a[@]}" $EXTRA 2>&1 | grep -E "IoU|Error|error|line|total|tris"
$PY -c "
import cv2,numpy as np,sys
i=[cv2.imread(f'renders/${T}_zoom{k}.png') for k in range($#)]
if len(i)%2 and len(i)>1: i.append(i[0]*0+225)
cv2.imwrite('renders/${T}_zooms.png',np.vstack([np.hstack(i[k:k+2]) for k in range(0,len(i),2)]) if len(i)>1 else i[0])"
rm -f renders/${T}_zoom[0-9].png
