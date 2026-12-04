# Writes latest.json, the file the in-app updater reads (#198): the version,
# the release notes, and the signed installer's URL and signature.
#
#   powershell -File scripts\updater-manifest.ps1 -Version <x.y.z> -Installer <setup.exe> `
#       -Url <where the installer is served> [-Notes <text>] -Out <latest.json>
#
# The installer's signature is <setup.exe>.sig, which build-release.ps1 writes
# when TAURI_SIGNING_PRIVATE_KEY is set. The Release workflow serves the
# installer from the release's downloads; a local updater test serves it from
# a static server (README, "Test the updater locally").

param(
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Url,
    [string]$Notes = '',
    [Parameter(Mandatory)][string]$Out
)

$ErrorActionPreference = 'Stop'
$sig = "$Installer.sig"
if (-not (Test-Path $sig)) {
    Write-Host "No signature at $sig; build with TAURI_SIGNING_PRIVATE_KEY set."
    exit 1
}

$manifest = [ordered]@{
    version   = $Version
    notes     = $Notes
    pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    platforms = [ordered]@{
        'windows-x86_64' = [ordered]@{
            signature = (Get-Content $sig -Raw).Trim()
            url       = $Url
        }
    }
}
# UTF-8 without a BOM: the updater parses the file as JSON.
$json = $manifest | ConvertTo-Json -Depth 4
$path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)
[System.IO.File]::WriteAllText($path, $json)
Write-Output $Out
