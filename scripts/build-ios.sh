#!/usr/bin/env bash
# Builds an UNSIGNED iOS app (.ipa) on macOS with Xcode. AltStore / SideStore sign it with your own Apple ID.
# Used by the "iOS release" GitHub workflows (in this repo, and in the puzzle repo, which adds the book's puzzles).
#
#   VERSION   app version (default: the one in package.json)
#   BUILD     build number (default: 1)
#   OUT       where the .ipa goes (default: ./MurdokuScanner.ipa)
#   MURDOKU_PUZZLES  the puzzle folder to put in (default: see scripts/puzzles.mjs)
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo"
VERSION="${VERSION:-$(node -p "require('./package.json').version")}"
BUILD="${BUILD:-1}"
OUT="${OUT:-$repo/MurdokuScanner.ipa}"
TMP="$(mktemp -d)"

# the iOS project (not kept in the repo: made here when it is not there yet)
npm run vendor:sdk
[ -d ios ] || npx cap add ios
npx cap sync ios
node scripts/puzzles.mjs --into ios/App/App/public
# UIKit start-up instead of SwiftUI, so it also runs on iOS 16/17 (see scripts/ios/AppDelegate.swift)
cp scripts/ios/*.swift ios/App/App/

# app icon, permissions, version
PLIST=ios/App/App/Info.plist
pb() { /usr/libexec/PlistBuddy -c "$1" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "$2" "$PLIST"; }
pb "Set :NSCameraUsageDescription Om een Murdoku-puzzel te fotograferen." "Add :NSCameraUsageDescription string Om een Murdoku-puzzel te fotograferen."
pb "Set :NSPhotoLibraryUsageDescription Om een foto van een puzzel te kiezen." "Add :NSPhotoLibraryUsageDescription string Om een foto van een puzzel te kiezen."
pb "Set :CFBundleShortVersionString $VERSION" "Add :CFBundleShortVersionString string $VERSION"
pb "Set :CFBundleVersion $BUILD" "Add :CFBundleVersion string $BUILD"
pb "Set :UIFileSharingEnabled true" "Add :UIFileSharingEnabled bool true"
# Xcode may override the plist with build settings: set those too
sed -i '' -e "s/MARKETING_VERSION = [^;]*;/MARKETING_VERSION = $VERSION;/g" \
          -e "s/CURRENT_PROJECT_VERSION = [^;]*;/CURRENT_PROJECT_VERSION = $BUILD;/g" ios/App/App.xcodeproj/project.pbxproj
# app icon: one 1024×1024 image without transparency
ICONSET=ios/App/App/Assets.xcassets/AppIcon.appiconset
ICON=$(ls "$ICONSET"/*.png | head -1)
sips -s format jpeg -z 1024 1024 web/icons/maskable-512.png --out "$TMP/icon.jpg"
sips -s format png "$TMP/icon.jpg" --out "$ICON"

# build (unsigned)
cd ios/App
if [ -d App.xcworkspace ]; then SRC="-workspace App.xcworkspace"; else SRC="-project App.xcodeproj"; fi
xcodebuild $SRC -scheme App -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath "$TMP/dd" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
APP=$(find "$TMP/dd/Build/Products/Release-iphoneos" -maxdepth 1 -name '*.app' | head -1)
# must not need anything that iOS 16/17 lacks
otool -L "$APP/App"
if otool -L "$APP/App" | grep -v weak | grep -q SwiftUICore; then echo "::error::App links SwiftUICore (iOS 18+ only)"; exit 1; fi
mkdir -p "$TMP/ipa/Payload"
cp -R "$APP" "$TMP/ipa/Payload/"
rm -f "$OUT"
(cd "$TMP/ipa" && zip -qry "$OUT" Payload)
ls -l "$OUT"
