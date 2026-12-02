#!/bin/sh
# Run against a directory holding the original front and oblique WebP photographs.
# Requires a JDK 17+ and Python 3 with Pillow's WebP decoder; no Android SDK.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
if [ "$#" -gt 1 ]; then
    echo "Usage: $0 [directory-of-original-photos]" >&2
    exit 2
fi
photos=${1:-"$here/../../../screen-array/leg-matcher/inputs"}
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
python3 "$here/real_chair_photo_check.py" decode "$photos" "$scratch"
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
set -- -d "$scratch" "$src/LegMatchScore.java" "$src/LegFrameRenderer.java" \
    "$src/ChairLegPhotoFit.java" "$here/ChairLegPhotoRegression.java"
if command -v javac >/dev/null 2>&1; then
    javac "$@"
else
    java -m jdk.compiler/com.sun.tools.javac.Main "$@"
fi
java -Xmx128m -cp "$scratch" au.com.progen3d.fitlab.ChairLegPhotoRegression \
    "$scratch/front.rgb" "$scratch/oblique.rgb" "$scratch/result.json"
python3 "$here/real_chair_photo_check.py" check "$photos" "$scratch"
