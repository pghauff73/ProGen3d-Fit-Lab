#!/bin/sh
# Plain Java with Pillow for decoding the bundled original WebP.
set -eu
figure_dir=${1:-}
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
photo="$here/../../../screen-array/leg-matcher/inputs/Screenshot_20261129_082631_Chrome~2.webp"
python3 - "$photo" "$tmp/front.rgb" <<'PY'
from pathlib import Path
import sys
from PIL import Image
with Image.open(sys.argv[1]) as image:
    Path(sys.argv[2]).write_bytes(image.convert("RGB").tobytes())
PY
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
set -- -d "$tmp" "$src/PixelField.java" "$src/ConnectedSquares.java" "$src/BoundaryNetwork.java" "$src/GuidedBoundaryFit.java" "$src/SquareWalker.java" "$here/ConnectedSquaresTest.java" "$here/PhotoEvidenceAudit.java"
if command -v javac >/dev/null 2>&1; then
    javac "$@"
else
    java -m jdk.compiler/com.sun.tools.javac.Main "$@"
fi
set -- "$tmp/front.rgb"
if [ -n "$figure_dir" ]; then set -- "$@" "$figure_dir"; fi
java -Xmx96m -cp "$tmp" au.com.progen3d.fitlab.ConnectedSquaresTest "$@"
