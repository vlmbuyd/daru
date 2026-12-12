#!/bin/sh
# Build the universal dictation helper and the in-process macOS modules.
set -e
cd "$(dirname "$0")"
mkdir -p build
# Preserve electron-builder's runtime defaults. Only the host app uses EventKit.
cp ../node_modules/app-builder-lib/templates/entitlements.mac.plist build/daru.entitlements.plist
/usr/libexec/PlistBuddy -c 'Add :com.apple.security.personal-information.calendars bool true' build/daru.entitlements.plist
/usr/libexec/PlistBuddy -c 'Add :com.apple.security.device.audio-input bool true' build/daru.entitlements.plist
node_headers=$(node -p 'require("node:path").resolve(process.execPath, "../../include/node")')
clang -O2 -fobjc-arc -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 \
  -bundle -undefined dynamic_lookup -framework AppKit -I "$node_headers" haptic.m -o build/daru-haptic.node
codesign --force --sign - --identifier local.daru.desktop.haptic build/daru-haptic.node
clang -O2 -fobjc-arc -fblocks -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 \
  -bundle -undefined dynamic_lookup -framework Foundation -framework EventKit \
  -I "$node_headers" calendar.m -o build/daru-calendar.node
codesign --force --sign - --identifier local.daru.desktop.calendar build/daru-calendar.node
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos12.0" dictation.swift -o "build/daru-dictation-$arch" \
    -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
done
lipo -create build/daru-dictation-arm64 build/daru-dictation-x86_64 -output build/daru-dictation
rm build/daru-dictation-arm64 build/daru-dictation-x86_64
codesign --force --sign - --identifier local.daru.desktop.dictation build/daru-dictation
