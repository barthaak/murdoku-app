#!/usr/bin/env bash
# Builds a debug APK on macOS/Linux. All output goes OUTSIDE the repo to ../builds/android.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
out="$(cd "$repo/.." && pwd)/builds/android"
mkdir -p "$out"
(cd "$repo" && { [ -d node_modules ] || npm install; } && npm run vendor:sdk && npx cap sync android \
  && node scripts/puzzles.mjs --into android/app/src/main/assets/public) # (the puzzles: see puzzles.mjs)
export MURDOKU_BUILD_DIR="$out/gradle"
(cd "$repo/android" && ./gradlew --project-cache-dir "$out/gradle-cache" --init-script "$repo/scripts/outside-build.gradle" assembleDebug)
apk="$(ls -t $(find "$out/gradle/app" -name '*.apk') | head -1)"
cp "$apk" "$out/murdoku-scanner-debug.apk"
echo "APK: $out/murdoku-scanner-debug.apk"
