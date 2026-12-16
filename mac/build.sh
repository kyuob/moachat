#!/bin/sh
set -eu

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
dist="$root/dist"
bundle="$dist/MoaChat.app"
bun_bin=${BUN_BIN:-$(command -v bun || echo "$HOME/.bun/bin/bun")}
mkdir -p "$bundle/Contents/MacOS"
scratch=$(mktemp -d "$dist/.mac-build.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
export TMPDIR="$scratch"

set --
if [ -d "$(xcrun --show-sdk-path)/System/Library/Frameworks/FoundationModels.framework" ]; then
    set -- -Xlinker -weak_framework -Xlinker FoundationModels
fi

swiftc "$@" -O -parse-as-library \
    -target "$(uname -m)-apple-macosx13.0" \
    -module-cache-path "$scratch/module-cache" \
    -framework SwiftUI -framework AppKit -framework Security -framework ApplicationServices \
    "$root"/mac/Sources/*.swift \
    -o "$bundle/Contents/MacOS/AICouncil"

cat > "$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key>
    <string>AICouncil</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundleIdentifier</key>
    <string>dev.aicouncil.mac</string>
    <key>CFBundleName</key>
    <string>MoaChat</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>0.2.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>13.0</string>
    <key>NSAppleEventsUsageDescription</key>
    <string>선택한 이메일 비서에게 질문을 보내고 답장을 받으려면 Mail 접근을 허용해 주세요.</string>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
PLIST

mkdir -p "$bundle/Contents/Resources/Avatars"
cp "$root"/mac/Resources/Avatars/*.png "$bundle/Contents/Resources/Avatars/"
if [ -f "$root/mac/Resources/AppIcon.icns" ]; then
    cp "$root/mac/Resources/AppIcon.icns" "$bundle/Contents/Resources/AppIcon.icns"
fi
"$bun_bin" build --compile "$root/src/cli.ts" --outfile "$bundle/Contents/Resources/ai-council-core"
chmod +x "$bundle/Contents/Resources/ai-council-core"
sign_identity=$(security find-identity -v -p codesigning 2>/dev/null | awk -F'"' '/Apple Development:/{print $2; exit}')
sign_identity=${sign_identity:--}
codesign --force -s "$sign_identity" "$bundle/Contents/Resources/ai-council-core"
codesign --force --deep -s "$sign_identity" "$bundle"
du -sh "$bundle"
