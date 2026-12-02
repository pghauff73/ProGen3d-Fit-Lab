#!/usr/bin/env sh
# Portable plain-JVM check. Some JRE images ship jdk.compiler but no javac launcher.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
classes=$(mktemp -d)
trap 'rm -rf "$classes"' EXIT HUP INT TERM
source_file="$here/../../app/src/main/java/au/com/progen3d/fitlab/LegMatchScore.java"
if command -v javac >/dev/null 2>&1; then
    javac -d "$classes" "$source_file" "$here/LegMatchScoreTest.java"
else
    java -m jdk.compiler/com.sun.tools.javac.Main -d "$classes" "$source_file" "$here/LegMatchScoreTest.java"
fi
java -cp "$classes" au.com.progen3d.fitlab.LegMatchScoreTest
