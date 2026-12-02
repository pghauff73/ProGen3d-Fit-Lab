#!/bin/sh
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
photos="${1:-$here/../../../screen-array/leg-matcher/inputs}"
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
python3 "$here/real_chair_photo_check.py" decode "$photos" "$tmp"
set -- -d "$tmp" "$src/PixelField.java" "$src/SquareWalker.java" "$src/OutwardFlow.java" "$src/GuidedBoundaryFit.java" "$src/BoundaryNetwork.java" "$src/MeasuredFlowPaths.java" "$here/PhotoFlowParityTest.java"
if command -v javac >/dev/null 2>&1; then javac "$@"; else java -m jdk.compiler/com.sun.tools.javac.Main "$@"; fi
java -Xmx128m -cp "$tmp" au.com.progen3d.fitlab.PhotoFlowParityTest "$tmp/front.rgb"
