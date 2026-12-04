# Prints the workspace version: the version under [workspace.package] in
# Cargo.toml. The one read of it, shared by scripts\release.ps1 and
# .github/workflows/release.yml. Exits 1 when Cargo.toml has none.
#
#   powershell -File scripts\workspace-version.ps1

$cargoToml = Join-Path (Split-Path -Parent $PSScriptRoot) 'Cargo.toml'
$text = [IO.File]::ReadAllText($cargoToml)
if ($text -notmatch '(?m)^\[workspace\.package\][^\[]*?^version = "([^"]+)"') {
    Write-Host 'no version under [workspace.package] in Cargo.toml' -ForegroundColor Red
    exit 1
}
$Matches[1]
# Set the exit code so callers that check $LASTEXITCODE see success.
exit 0
