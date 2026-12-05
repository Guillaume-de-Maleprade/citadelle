# Builds the release exes and zips them with the README, the LICENSE and the
# third-party notices:
#   target\dist\citadelle-<version>-<sha>[-dirty].zip
#
#   powershell -File scripts\package-release.ps1
#
# Build output goes to the host; the zip's absolute path is the last line.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

& (Join-Path $PSScriptRoot 'build-release.ps1') | Out-Host
if ($LASTEXITCODE -ne 0) { exit 1 }

$version = (Select-String -Path (Join-Path $root 'Cargo.toml') -Pattern '^version = "(.+)"' | Select-Object -First 1).Matches[0].Groups[1].Value
$sha = git -C $root rev-parse --short HEAD
if (git -C $root status --porcelain) { $sha += '-dirty' }

$dist = Join-Path $root 'target\dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zip = Join-Path $dist "citadelle-$version-$sha.zip"
$files = 'target\release\citadelle-app.exe', 'target\release\citadelle.exe', 'README.md', 'LICENSE', 'assets\THIRD-PARTY-NOTICES.txt' | ForEach-Object { Join-Path $root $_ }
Compress-Archive -Path $files -DestinationPath $zip -Force
Write-Output $zip
