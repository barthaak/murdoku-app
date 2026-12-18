# Start de web-app lokaal op http://localhost:8765
# Vereist Node (zie docs/installatie.md). Maakt eerst de Anthropic-SDK aan (nodig om foto's te scannen).
. (Join-Path $PSScriptRoot 'dev-env.ps1')
$repo = Split-Path $PSScriptRoot -Parent
Push-Location $repo
cmd /c "npm run vendor:sdk 2>&1"
Pop-Location
Start-Process "http://localhost:8765"
node (Join-Path $PSScriptRoot 'serve.mjs') 8765
