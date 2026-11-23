# Builds the standalone release exe: target\release\citadelle-app.exe.
#
#   powershell -File scripts\build-release.ps1 [-Frontend]
#
# - Rebuilds the frontend only when a file under app\ that feeds it is newer
#   than the last build. -Frontend forces it. An Angular build rewrites
#   app\dist, which makes cargo recompile citadelle-app, so skipping an
#   unneeded one saves that too.
# - Always uses the same cargo flags (release, custom-protocol on), so cargo
#   reuses target\release. A plain `cargo build --release` flips the tauri
#   feature set and rebuilds tauri and everything above it; the exe it gives
#   is also blank (it points at the dev server).
# - Refuses while that exe is running, since Windows locks it.

param([switch]$Frontend)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'app'
$exe = Join-Path $root 'target\release\citadelle-app.exe'
$index = Join-Path $app 'dist\app\browser\index.html'
$started = Get-Date

$running = Get-Process citadelle-app -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
if ($running) {
    Write-Host "The release exe is running (PID $($running.Id -join ', ')); close it first."
    exit 1
}

function Get-NewestInput {
    $files = @(Get-ChildItem (Join-Path $app 'src') -Recurse -File)
    $files += Get-ChildItem $app -File | Where-Object { $_.Name -match '^(angular|package|package-lock|tsconfig.*)\.json$' }
    $public = Join-Path $app 'public'
    if (Test-Path $public) { $files += Get-ChildItem $public -Recurse -File }
    ($files | Measure-Object LastWriteTime -Maximum).Maximum
}

if (-not (Test-Path (Join-Path $app 'node_modules'))) {
    Write-Host '==> Installing frontend dependencies'
    Push-Location $app
    try { npm ci | Out-Host; if ($LASTEXITCODE -ne 0) { exit 1 } } finally { Pop-Location }
    $Frontend = $true
}

$stale = $Frontend -or -not (Test-Path $index) -or ((Get-NewestInput) -gt (Get-Item $index).LastWriteTime)
if ($stale) {
    Write-Host '==> Building the frontend'
    Push-Location $app
    try { npm run build | Out-Host; if ($LASTEXITCODE -ne 0) { exit 1 } } finally { Pop-Location }
} else {
    Write-Host '==> Frontend unchanged since the last build, skipped (-Frontend forces it)'
}

Write-Host '==> Building the release exe'
Push-Location $root
try {
    cargo build --release -p citadelle-app --features tauri/custom-protocol | Out-Host
    if ($LASTEXITCODE -ne 0) { exit 1 }
} finally { Pop-Location }

$took = [int]((Get-Date) - $started).TotalSeconds
Write-Host "Built in $took s: $exe"
