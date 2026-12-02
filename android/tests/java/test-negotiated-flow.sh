#!/bin/sh
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT HUP INT TERM
set -- -d "$out" "$src/PixelField.java" "$src/CirculationFit.java" "$here/CirculationFitTest.java"
if command -v javac >/dev/null 2>&1; then javac "$@"; else java -m jdk.compiler/com.sun.tools.javac.Main "$@"; fi
java -cp "$out" au.com.progen3d.fitlab.CirculationFitTest
