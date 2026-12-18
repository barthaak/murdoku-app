# Bouwt een debug-APK. Alle build-output komt BUITEN de repo in ..\builds\android.
# Vereist: Node, Java 21 en de Android SDK (zie docs/installatie.md); dev-env.ps1 zoekt ze op.
. (Join-Path $PSScriptRoot 'dev-env.ps1') -NeedAndroid
$repo = Split-Path $PSScriptRoot -Parent
$out = Join-Path (Split-Path $repo -Parent) 'builds\android'
New-Item -ItemType Directory -Force $out | Out-Null
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { Write-Host "FOUT bij: $what" -ForegroundColor Red; exit 1 } }

Push-Location $repo
cmd /c "npm run vendor:sdk 2>&1"; Assert-Ok 'npm run vendor:sdk'
cmd /c "npx cap sync android 2>&1"; Assert-Ok 'npx cap sync android'
# the book's puzzles, also when they are in the puzzle repo next to this one (see puzzles.mjs)
node scripts\puzzles.mjs --into android\app\src\main\assets\public; Assert-Ok 'puzzels'
Pop-Location

$env:MURDOKU_BUILD_DIR = Join-Path $out 'gradle'
$android = Join-Path $repo 'android'
$cache = Join-Path $out 'gradle-cache'
$init = Join-Path $repo 'scripts\outside-build.gradle'
cmd /c "cd /d `"$android`" && .\gradlew.bat --console=plain --no-daemon --project-cache-dir `"$cache`" --init-script `"$init`" assembleDebug 2>&1"
$code = $LASTEXITCODE
if ($code -ne 0) { Write-Host 'FOUT bij: gradle assembleDebug' -ForegroundColor Red; exit 1 }

$apk = Get-ChildItem -Recurse -Filter '*.apk' (Join-Path $out 'gradle\app') | Sort-Object LastWriteTime -Descending | Select-Object -First 1
Copy-Item $apk.FullName (Join-Path $out 'murdoku-scanner-debug.apk') -Force
Write-Host "APK: $(Join-Path $out 'murdoku-scanner-debug.apk')"
