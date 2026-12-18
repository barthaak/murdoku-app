# Kopieert de web-app naar ..\builds\web (buiten de repo), bv. om te hosten of als zip te delen.
. (Join-Path $PSScriptRoot 'dev-env.ps1')
$repo = Split-Path $PSScriptRoot -Parent
$out = Join-Path (Split-Path $repo -Parent) 'builds\web'
Push-Location $repo
cmd /c "npm run vendor:sdk 2>&1"
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Write-Host 'FOUT bij: npm run vendor:sdk' -ForegroundColor Red; exit 1 }
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
Copy-Item -Recurse (Join-Path $repo 'web') $out
# the book's puzzles, also when they are in the puzzle repo next to this one (see puzzles.mjs)
node (Join-Path $PSScriptRoot 'puzzles.mjs') --into $out
Compress-Archive -Path (Join-Path $out '*') -DestinationPath (Join-Path (Split-Path $out -Parent) 'murdoku-scanner-web.zip') -Force
Write-Host "Web build: $out"
