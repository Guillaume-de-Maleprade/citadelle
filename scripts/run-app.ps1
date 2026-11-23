# Launches Citadelle for a smoke check or screenshots, and fails fast.
#
#   powershell -File scripts\run-app.ps1 [-Repo <folder>] [-Release] [-DebugPort 9222] [-TimeoutSec 900]
#   powershell -File scripts\run-app.ps1 -Stop
#
# - Runs from the repo root (the Tauri CLI panics when started from app\).
# - Uses a throwaway APPDATA under %TEMP%\citadelle-run, so the user's real
#   state and snippets are untouched. -RealAppData opts out.
# - Opens WebView2 remote debugging on -DebugPort (0 turns it off), for
#   chrome-devtools screenshots.
# - -Release builds a standalone exe (frontend embedded, custom-protocol on)
#   instead of `tauri dev`.
# - Returns once the window is up (exit 0), or as soon as the build or app
#   panics or exits (exit 1, with the log tail). The app keeps running;
#   -Stop closes everything this script started.
#
# The app is single-instance: a second launch only forwards its repo path to
# the running window, so this refuses to start while one is already open.

param(
    [string]$Repo,
    [switch]$Release,
    [int]$DebugPort = 9222,
    [int]$TimeoutSec = 900,
    [switch]$RealAppData,
    [switch]$Stop
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$runDir = Join-Path $env:TEMP 'citadelle-run'
$pidFile = Join-Path $runDir 'launcher.pid'
$log = Join-Path $runDir 'app.log'
$errLog = Join-Path $runDir 'app.err.log'

function Stop-Run {
    if (Test-Path $pidFile) {
        $launcher = Get-Content $pidFile
        # taskkill writes to stderr when the tree is already gone; that is fine.
        $ErrorActionPreference = 'Continue'
        & taskkill.exe /PID $launcher /T /F 2>&1 | Out-Null
        $ErrorActionPreference = 'Stop'
        Remove-Item $pidFile
    }
    # tauri dev can leave the app it spawned behind its launcher's tree.
    Get-Process citadelle-app -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -like "$root\target\*" } |
        Stop-Process -Force
}

function Show-Tail {
    foreach ($file in @($log, $errLog)) {
        if (Test-Path $file) { Get-Content $file -Tail 25 }
    }
}

if ($Stop) {
    Stop-Run
    Write-Host 'Stopped.'
    exit 0
}

$running = Get-Process citadelle-app -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "Citadelle is already running (PID $($running.Id -join ', ')). A second launch would only forward to it."
    Write-Host 'Close it, or run this script with -Stop if this script started it.'
    exit 1
}

New-Item -ItemType Directory -Force $runDir | Out-Null
Remove-Item $log, $errLog -ErrorAction SilentlyContinue
if (-not $RealAppData) {
    $env:APPDATA = Join-Path $runDir 'appdata'
    New-Item -ItemType Directory -Force $env:APPDATA | Out-Null
}
if ($DebugPort -gt 0) {
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$DebugPort"
}
$repoArgs = @()
if ($Repo) { $repoArgs = @('"' + [IO.Path]::GetFullPath($Repo) + '"') }

if ($Release) {
    Write-Host '==> Building the frontend'
    Push-Location (Join-Path $root 'app')
    try { npm run build | Out-Host; if ($LASTEXITCODE -ne 0) { exit 1 } } finally { Pop-Location }
    Write-Host '==> Building the release exe'
    Push-Location $root
    try {
        cargo build --release -p citadelle-app --features tauri/custom-protocol | Out-Host
        if ($LASTEXITCODE -ne 0) { exit 1 }
    } finally { Pop-Location }
    $program = '"' + (Join-Path $root 'target\release\citadelle-app.exe') + '"'
} else {
    if (Get-NetTCPConnection -LocalPort 4200 -State Listen -ErrorAction SilentlyContinue) {
        Write-Host 'Port 4200 is taken (a dev server from an earlier run?). Run with -Stop or free it first.'
        exit 1
    }
    $program = '"' + (Join-Path $root 'app\node_modules\.bin\tauri.cmd') + '" dev -- --'
}
# cmd writes the log itself, and Start-Process without -Redirect* goes through
# ShellExecute, so the app inherits none of this script's handles: a caller
# that pipes or captures this script's output is not held open by the app.
$line = ($program, ($repoArgs -join ' '), "> `"$log`" 2> `"$errLog`"") -join ' '
$launcher = Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$line`"" -WorkingDirectory $root `
    -WindowStyle Hidden -PassThru
Set-Content -Path $pidFile -Value $launcher.Id

Write-Host "Log: $log"
$deadline = (Get-Date).AddSeconds($TimeoutSec)
$nextNote = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    $window = Get-Process citadelle-app -ErrorAction SilentlyContinue |
        Where-Object { $_.MainWindowHandle -ne 0 }
    if ($window) {
        Write-Host "Ready: citadelle-app PID $($window.Id -join ', '), APPDATA $env:APPDATA."
        if ($DebugPort -gt 0) { Write-Host "WebView2 debugging: http://127.0.0.1:$DebugPort" }
        exit 0
    }
    $logs = @($log, $errLog) | Where-Object { Test-Path $_ }
    $failed = $logs -and (Select-String -Path $logs -Pattern 'panicked|error\[E|error: ' -Quiet)
    if ($launcher.HasExited -or $failed) {
        Write-Host 'Launch failed:'
        Show-Tail
        Stop-Run
        exit 1
    }
    if ((Get-Date) -gt $nextNote) {
        $last = Get-Content $errLog, $log -Tail 1 -ErrorAction SilentlyContinue | Select-Object -Last 1
        Write-Host "... still starting: $last"
        $nextNote = (Get-Date).AddSeconds(30)
    }
}
Write-Host "No window after $TimeoutSec s:"
Show-Tail
Stop-Run
exit 1
