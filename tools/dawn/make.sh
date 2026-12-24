#!/bin/sh
# All pictures of the loading screen, about half an hour on four cores. Needs Python with bpy, numba, numpy, scipy and pillow, and Node with sharp.
# usage: PY=/path/to/python MODS=/dir/with/node_modules/sharp sh tools/dawn/make.sh <work dir>
set -e; mkdir -p "$1"; D=$(cd "$1" && pwd); cd "$(dirname "$0")"; PY=${PY:-python3}
$PY dawn.py terrain "$D"
for K in "" tall; do $PY dawn.py env "$D" $K; done
$PY ridge.py "$D" 2048 40; $PY ridge.py "$D" 1080 40 tall
$PY dawn.py range "$D" 4096; $PY dawn.py range "$D" 2160 tall
for K in "" tall; do $PY dawn.py layers "$D" $K; done
node pack.mjs "$D"
