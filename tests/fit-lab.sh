#!/usr/bin/env bash
# Portable checks. Run from any directory. FITLAB_SCREEN_ARRAY_BIN adds host tests.
set -euo pipefail
cd "$(dirname "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
export CHROMIUM="${CHROMIUM:-$(python3 -c 'from playwright.sync_api import sync_playwright
with sync_playwright() as p: print(p.chromium.executable_path)')}"
mkdir -p "$temp/base"
export BASE_CHAIR_OUTPUT="$temp/base/chair.p3d"
export FITLAB_CHROMIUM="$CHROMIUM" CURVE_OUTPUT="$temp/chair.p3d" CLOCK_OUTPUT="$temp/time.p3d" OBJECT_OUTPUT="$temp/object.p3d"
node --test android/tests/precision.test.mjs pixel-field/ridge.test.mjs pixel-field/tests/*.test.mjs android/tests/lighting.test.mjs android/tests/production.test.mjs android/tests/object.test.mjs android/tests/evidence.test.mjs android/tests/dimensions.test.mjs
node pixel-field/study-material.mjs > "$temp/material.csv"
cmp "$temp/material.csv" docs/pixel-field/material-study.csv
node pixel-field/study-material.mjs --module > "$temp/profiles.js"
cmp "$temp/profiles.js" pixel-field/chair-profiles.js
node pixel-field/study-noise.mjs > "$temp/study.csv"
cmp "$temp/study.csv" docs/pixel-field/noise-study.csv
node pixel-field/study-noise.mjs --adaptive > "$temp/adaptive.csv"
cmp "$temp/adaptive.csv" android/studies/1.5/noise.csv
node pixel-field/study-material.mjs --robust > "$temp/robust.csv"
cmp "$temp/robust.csv" android/studies/1.5/material.csv
node android/tests/field-records.test.mjs
node android/tests/pixel-neighbors.test.mjs
node screen-array/tests/curve-check.mjs
node screen-array/tests/consensus.mjs
c++ -std=c++17 screen-array/tests/curve-visibility.cpp -o "$temp/visibility"
"$temp/visibility"
(
    cd screen-array/examples/automatic-chair
    node check.mjs study.json
    node leave-one-out.mjs
)
python3 android/workspace/assemble.py --sync
git diff --exit-code -- android/workspace/lab-assets.js android/app/src/main/assets/workspace.html screen-array/examples/automatic-chair
python3 pixel-field/build.py
for test in activation field photo curves examples pixel-workspace studio reference production assistant object evidence foreground; do
    python3 "android/tests/$test-browser.py"
done
for test in android/tests/java/test-*.sh; do bash "$test"; done
cmake -S screen-array/examples/chair-contours -B "$temp/build" -DCMAKE_BUILD_TYPE=Release
cmake --build "$temp/build" -j2
inputs=screen-array/examples/chair-contours/examples/inputs
"$temp/build/chairmap" "$inputs/phantom.png" "$temp/results" --height "$inputs/height.png" --z-scale .001
if [[ -n "${FITLAB_SCREEN_ARRAY_BIN:-}" ]]; then
    export FITLAB_SCREEN_ARRAY_BIN="$(realpath "$FITLAB_SCREEN_ARRAY_BIN")"
    for test in screen-array/tests/*smoke.py; do python3 "$test" "$FITLAB_SCREEN_ARRAY_BIN"; done
    python3 screen-array/tests/exports.py "$BASE_CHAIR_OUTPUT" "$CURVE_OUTPUT" "$CLOCK_OUTPUT" "$OBJECT_OUTPUT"
    python3 screen-array/examples/automatic-chair/native_check.py "$FITLAB_SCREEN_ARRAY_BIN"
    git diff --exit-code -- screen-array/examples/automatic-chair/silhouettes.csv
    # The legacy project test writes screenshots. Keep them outside the checkout.
    mkdir -p "$temp/android/app/src/main" "$temp/docs/fit-lab-0.4/images"
    cp -R android/tests "$temp/android/"
    cp -R android/app/src/main/assets "$temp/android/app/src/main/"
    node "$temp/android/tests/project-browser.mjs"
fi
