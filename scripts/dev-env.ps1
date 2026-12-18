# Zoekt de benodigde tools en zet ze klaar in deze PowerShell-sessie. Wordt door de andere scripts geladen.
#   . .\scripts\dev-env.ps1            (alleen Node nodig)
#   . .\scripts\dev-env.ps1 -NeedAndroid   (ook Java en de Android SDK)
# Volgorde: een eigen ..\tools\env.ps1 naast de repo (als die er is), anders wat al geïnstalleerd is
# (Node uit het PATH, Java en de SDK van Android Studio op hun standaardplek).
param([switch]$NeedAndroid) # (not "$Android": the scripts that load this use $android themselves)

$repo = Split-Path $PSScriptRoot -Parent
$own = Join-Path (Split-Path $repo -Parent) 'tools\env.ps1'
if (Test-Path $own) { . $own }

if (-not $env:JAVA_HOME) {
  foreach ($p in @("$env:ProgramFiles\Android\Android Studio\jbr", "$env:LOCALAPPDATA\Programs\Android Studio\jbr")) {
    if (Test-Path "$p\bin\java.exe") { $env:JAVA_HOME = $p; $env:Path = "$p\bin;$env:Path"; break }
  }
}
if (-not $env:ANDROID_HOME) {
  $sdk = "$env:LOCALAPPDATA\Android\Sdk"
  if (Test-Path $sdk) { $env:ANDROID_HOME = $sdk; $env:ANDROID_SDK_ROOT = $sdk; $env:Path = "$sdk\platform-tools;$env:Path" }
}

$missing = @()
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { $missing += 'Node.js 22 of nieuwer (https://nodejs.org)' }
if ($NeedAndroid) {
  if (-not $env:JAVA_HOME -and -not (Get-Command java -ErrorAction SilentlyContinue)) { $missing += 'Java 21 (zit in Android Studio: https://developer.android.com/studio)' }
  if (-not $env:ANDROID_HOME) { $missing += 'de Android SDK (installeer Android Studio en open hem één keer)' }
}
if ($missing) {
  Write-Host 'Niet gevonden:' -ForegroundColor Red
  $missing | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  Write-Host 'Zie docs/installatie.md, stap 5.' -ForegroundColor Red
  throw 'Benodigde tools ontbreken (zie hierboven).'
}
if (-not (Test-Path (Join-Path $repo 'node_modules'))) {
  Write-Host 'Eenmalig: npm install ...'
  Push-Location $repo; cmd /c "npm install 2>&1"; Pop-Location
}
