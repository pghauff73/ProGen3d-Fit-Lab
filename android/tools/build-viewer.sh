#!/usr/bin/env bash
# Rebuild the offline WebGL 2 bundle from pinned dependencies.
set -eu
cd "$(dirname "$0")/.."
root="$PWD"
cd tools/viewer-vendor
npm ci --ignore-scripts
# Bundle from this directory so imports resolve against the pinned lock file.
node_modules/.bin/esbuild --bundle --minify --format=iife --legal-comments=inline \
  --sourcefile=viewer-source.mjs --loader=js \
  --outfile="$root/workspace/viewer-bundle.js" < "$root/workspace/viewer-source.mjs"
# esbuild carries GLSL source indentation into the generated HTML. Remove
# trailing blanks so the committed offline asset passes git diff --check.
sed -i 's/[[:blank:]]*$//' "$root/workspace/viewer-bundle.js"
# Keep the offline HTML and WebView asset self-contained, including the notices.
{
  printf '\n/*!\n'
  cat THREE-LICENSE.txt FFLATE-LICENSE.txt
  printf '\n*/\n'
} >> "$root/workspace/viewer-bundle.js"
