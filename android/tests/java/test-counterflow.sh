#!/bin/sh
# Signed counterflow, geometric crossings and free reversal checks using a plain JDK.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
set -- -d "$tmp" "$src/PixelField.java" "$src/SquareWalker.java" "$src/OutwardFlow.java" "$here/CounterflowTest.java"
if command -v javac >/dev/null 2>&1; then javac "$@"; else java -m jdk.compiler/com.sun.tools.javac.Main "$@"; fi
java -cp "$tmp" au.com.progen3d.fitlab.CounterflowTest
