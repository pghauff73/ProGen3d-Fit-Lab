#!/bin/sh
# Original-photo replay uses the source WebPs bundled with Fit Lab, Pillow and a standard JDK.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
python3 "$here/real_chair_photo_check.py" decode "$here/../../../screen-array/leg-matcher/inputs" "$tmp"
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
set -- -d "$tmp" "$src/PixelField.java" "$src/SquareWalker.java" "$src/OutwardFlow.java" "$here/WalkerFlowTest.java"
if command -v javac >/dev/null 2>&1; then javac "$@"; else java -m jdk.compiler/com.sun.tools.javac.Main "$@"; fi
java -Xmx192m -cp "$tmp" au.com.progen3d.fitlab.WalkerFlowTest "$tmp/front.rgb" "$here/front-walker-v11.txt"
