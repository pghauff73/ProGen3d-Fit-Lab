#!/usr/bin/env bash
set -euo pipefail

android_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
ndk="${ANDROID_NDK_ROOT:-${ANDROID_HOME:?Set ANDROID_HOME to your SDK}/ndk/28.2.13676358}"
toolchain="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin"
if [[ ! -x "$toolchain/llvm-ar" ]]; then
    printf '%s\n' 'Install Android NDK 28.2.13676358 for Linux x86_64.' >&2
    exit 1
fi

version=3.5.5
deps="$android_dir/.native-deps"
source_dir="$deps/openssl-$version"
if [[ -s "$source_dir/libcrypto.a" ]]; then
    exit 0
fi

mkdir -p "$deps"
stage=$(mktemp -d "$deps/openssl-build.XXXXXX")
trap 'rm -rf "$stage"' EXIT
cd "$stage"
archive="openssl-$version.tar.gz"
curl -fsSL --retry 2 "https://github.com/openssl/openssl/releases/download/openssl-$version/$archive" -o "$archive"
printf '%s  %s\n' b28c91532a8b65a1f983b4c28b7488174e4a01008e29ce8e69bd789f28bc2a89 "$archive" | sha256sum -c -
tar -xzf "$archive"
cd "openssl-$version"
export ANDROID_NDK_ROOT="$ndk"
export PATH="$toolchain:$PATH"
./Configure android-arm64 -D__ANDROID_API__=26 no-shared no-tests no-apps no-docs
make -j"${FITLAB_BUILD_JOBS:-4}" build_generated
make -j"${FITLAB_BUILD_JOBS:-4}" libcrypto.a
mv -- "$PWD" "$source_dir"
