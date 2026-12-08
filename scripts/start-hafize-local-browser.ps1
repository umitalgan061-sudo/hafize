$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js 24+ kurulu olmali. https://nodejs.org/' }
$Version = & $Node.Source --version
if ($Version -notmatch '^v(\d+)\.') { throw 'Node.js surumu okunamadi.' }
if ([int]$Matches[1] -lt 24) { throw 'Node.js 24 veya daha yeni bir surum gerekli.' }
Write-Host 'Hafize yerel tarayici baslatiliyor. Yonetici yetkisi gerekmiyor.'
Push-Location $Root
try { & $Node.Source 'browser-worker/local-companion.mjs'; if ($LASTEXITCODE -ne 0) { throw "Yerel tarayici kapandi: $LASTEXITCODE" } }
finally { Pop-Location }
