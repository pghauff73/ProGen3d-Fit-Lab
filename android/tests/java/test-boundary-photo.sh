#!/bin/sh
# Scan the authentic chair images and compare the guided fit against frozen cases.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
photos="${1:-$here/../../../screen-array/leg-matcher/inputs}"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
python3 "$here/real_chair_photo_check.py" decode "$photos" "$scratch"
python3 - "$photos" "$scratch" <<'PY'
import hashlib, sys
from pathlib import Path
from PIL import Image
source, out = map(Path, sys.argv[1:])
for name, photo, digest in (
    ("side","Screenshot_20261129_082626_Chrome.webp","45feae71c2a97223fa3de0b5184bfde3e1fa46e82cdffaedb3a2d88bdfa8d686"),
    ("rear","Screenshot_20261129_082620_Chrome(1).webp","63b28a61ed25815fd1d9caf43bad68d602524b0a4f8d28b24509aa5f5692bf95")
):
    f = source / photo
    if hashlib.sha256(f.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected original {name} photo")
    with Image.open(f) as image:
        (out / (name + ".rgb")).write_bytes(image.convert("RGB").tobytes())
PY
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
set -- -d "$scratch" "$src/PixelField.java" "$src/BoundaryNetwork.java" "$src/GuidedBoundaryFit.java" "$here/BoundaryNetworkTest.java"
if command -v javac >/dev/null 2>&1; then javac "$@"; else java -m jdk.compiler/com.sun.tools.javac.Main "$@"; fi
java -Xmx128m -cp "$scratch" au.com.progen3d.fitlab.BoundaryNetworkTest \
    "$scratch/front.rgb" "$scratch/oblique.rgb" "$scratch/side.rgb" "$scratch/rear.rgb"
