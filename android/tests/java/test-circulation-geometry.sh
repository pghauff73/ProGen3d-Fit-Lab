#!/bin/sh
# Black-box geometric and source-evidence controls for the circulation fitter.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
set -- -d "$tmp" "$src/PixelField.java" "$src/CirculationFit.java" "$here/CirculationGeometryTest.java"
if command -v javac >/dev/null 2>&1; then javac "$@"; else java -m jdk.compiler/com.sun.tools.javac.Main "$@"; fi
java -cp "$tmp" au.com.progen3d.fitlab.CirculationGeometryTest
