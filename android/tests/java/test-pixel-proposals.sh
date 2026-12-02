#!/bin/sh
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
src="$here/../../app/src/main/java/au/com/progen3d/fitlab"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT HUP INT TERM
if command -v javac >/dev/null; then
    javac -d "$out" "$src/PixelField.java" "$src/PixelProposals.java" "$here/PixelProposalsTest.java"
else
    java -m jdk.compiler/com.sun.tools.javac.Main -d "$out" "$src/PixelField.java" "$src/PixelProposals.java" "$here/PixelProposalsTest.java"
fi
java -cp "$out" au.com.progen3d.fitlab.PixelProposalsTest
