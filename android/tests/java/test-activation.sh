#!/bin/sh
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
classes=$(mktemp -d)
trap 'rm -rf "$classes"' EXIT HUP INT TERM
src="$here/../../app/src/main/java/au/com/progen3d/fitlab/LicenseVerifier.java"
javac -d "$classes" "$src" "$here/LicenseVerifierTest.java"
node --input-type=module - "$here/../activation-fixture.mjs" <<'JS' | java -cp "$classes" au.com.progen3d.fitlab.LicenseVerifierTest
const {fixture}=await import(process.argv[2]);
const f=fixture();
console.log([f.pub,f.valid,f.future,f.expired,fixture().pub].join('\n'));
JS
