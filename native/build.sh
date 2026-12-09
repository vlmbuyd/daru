#!/bin/sh
# Builds the universal dictation helper into native/build/daru-dictation.
set -e
cd "$(dirname "$0")"
mkdir -p build
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos12.0" dictation.swift -o "build/daru-dictation-$arch" \
    -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
done
lipo -create build/daru-dictation-arm64 build/daru-dictation-x86_64 -output build/daru-dictation
rm build/daru-dictation-arm64 build/daru-dictation-x86_64
codesign --force --sign - --identifier local.daru.desktop.dictation build/daru-dictation
