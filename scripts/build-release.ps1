# Builds both release exes, which ship in one folder (spec §2), and the
# per-user installer holding both:
#   target\release\citadelle-app.exe   the app
#   target\release\citadelle.exe       the CLI and MCP server
#   target\release\bundle\nsis\Citadelle_<version>_x64-setup.exe
#   target\release\bundle\nsis\Citadelle_<version>_x64-setup.exe.sig
#     (the update signature, only with TAURI_SIGNING_PRIVATE_KEY set)
#
#   powershell -File scripts\build-release.ps1 [-Frontend]
#
# - Rebuilds the frontend only when a file under app\ that feeds it is newer
#   than the last build. -Frontend forces it. An Angular build rewrites
#   app\dist, which makes cargo recompile citadelle-app, so skipping an
#   unneeded one saves that too.
# - Always builds both exes in one cargo call with the same flags (release,
#   custom-protocol on), so cargo reuses target\release and the CLI never
#   lags behind the app. A plain `cargo build --release` flips the tauri
#   feature set and rebuilds tauri and everything above it; the app exe it
#   gives is also blank (it points at the dev server).
# - Bundles the installer from those exes with `tauri bundle`, never
#   `tauri build`, which would rebuild them. tauri.installer.conf.json adds
#   the CLI to the installer only here: as a resource in tauri.conf.json,
#   every cargo build of the app would need the CLI built first.
# - With TAURI_SIGNING_PRIVATE_KEY (and its _PASSWORD) set, also signs the
#   installer for the in-app updater (tauri.updater.conf.json). Without
#   the key it skips that: tauri bundle can't sign without it.
# - Refuses while either exe is running, since Windows locks it.
# - Builds a dev build unless CITADELLE_RELEASE=1, which only the release
#   workflow sets. A dev build uses %APPDATA%\Citadelle Dev and the app id
#   in tauri.dev.conf.json, so it never shares data with the installed app;
#   its installer installs as "Citadelle Dev" beside it.

param([switch]$Frontend)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'app'
$exe = Join-Path $root 'target\release\citadelle-app.exe'
$cli = Join-Path $root 'target\release\citadelle.exe'
$index = Join-Path $app 'dist\app\browser\index.html'
$started = Get-Date

$running = @(Get-Process citadelle-app, citadelle -ErrorAction SilentlyContinue | Where-Object { $_.Path -in $exe, $cli })
if ($running) {
    $list = ($running | ForEach-Object { "$($_.Name) (PID $($_.Id))" }) -join ', '
    Write-Host "A release exe is running: $list; close it first."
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

Write-Host '==> Building the release exes (app and CLI)'
Push-Location $root
try {
    cargo build --release -p citadelle-app -p citadelle-cli --features tauri/custom-protocol | Out-Host
    if ($LASTEXITCODE -ne 0) { exit 1 }
} finally { Pop-Location }

Write-Host '==> Bundling the installer'
Push-Location $app
try {
    # A signature left by an earlier build would not match the new installer.
    Remove-Item (Join-Path $root 'target\release\bundle\nsis\*.sig') -ErrorAction SilentlyContinue
    $configs = @('--config', 'crates/citadelle-app/tauri.installer.conf.json')
    if ($env:CITADELLE_RELEASE -ne '1') {
        Write-Host '    Dev build (CITADELLE_RELEASE is not 1): own data and app id'
        $configs += '--config', 'crates/citadelle-app/tauri.dev.conf.json'
    }
    if ($env:TAURI_SIGNING_PRIVATE_KEY) {
        $configs += '--config', 'crates/citadelle-app/tauri.updater.conf.json'
    } else {
        Write-Host '    TAURI_SIGNING_PRIVATE_KEY is unset: no update signature'
    }
    npm run tauri -- bundle --bundles nsis --features tauri/custom-protocol @configs | Out-Host
    if ($LASTEXITCODE -ne 0) { exit 1 }
} finally { Pop-Location }
$installer = Get-ChildItem (Join-Path $root 'target\release\bundle\nsis') -Filter '*-setup.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $installer) {
    Write-Host 'tauri bundle exited 0 but left no *-setup.exe in target\release\bundle\nsis.'
    exit 1
}

$took = [int]((Get-Date) - $started).TotalSeconds
Write-Host "Built in $took s:"
Write-Host "  $exe"
Write-Host "  $cli"
Write-Host "  $($installer.FullName)"
if (Test-Path "$($installer.FullName).sig") { Write-Host "  $($installer.FullName).sig" }
