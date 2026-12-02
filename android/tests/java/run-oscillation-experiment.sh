#!/bin/sh
# Write the production clock's signed positions and speeds to standard output as CSV.
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT HUP INT TERM
set -- -d "$build" "$src/PixelField.java" "$src/SquareWalker.java" "$src/OutwardFlow.java" "$here/OscillationExperiment.java"
if command -v javac >/dev/null 2>&1; then javac "$@"; else java -m jdk.compiler/com.sun.tools.javac.Main "$@"; fi
java -cp "$build" au.com.progen3d.fitlab.OscillationExperiment
