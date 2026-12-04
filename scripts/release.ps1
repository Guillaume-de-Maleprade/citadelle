# Cuts release <version> in two runs of the same command, from a clean master:
#
#   powershell -File scripts\release.ps1 0.2.0
#
# 1. First run: bumps [workspace.package] version in Cargo.toml, refreshes
#    Cargo.lock, commits "Release v<version>" on release/v<version>, pushes it
#    and opens a PR into master (direct commits on master are blocked).
# 2. Merge that PR, then run the same command again: it pulls master, tags the
#    commit that brought the new version in (the PR's merge commit)
#    v<version> and pushes the tag. .github/workflows/release.yml then builds
#    a draft GitHub Release, which the maintainer publishes by hand.
#
# When Cargo.toml already has <version> (the first release, 0.1.0), the first
# run tags master straight away.
#
# Refuses on a dirty tree, off master, when local master has commits origin
# lacks, and on a version that isn't higher than both the last v* tag and
# the version in Cargo.toml. Needs git, cargo and an authenticated gh.

param(
    [Parameter(Mandatory = $true)][string]$Version
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cargoToml = Join-Path $root 'Cargo.toml'
$tag = "v$Version"
$branch = "release/$tag"

function Stop-Release($message) {
    Write-Host "release: $message" -ForegroundColor Red
    exit 1
}

# Runs git in the repo and stops the release when it fails.
function Invoke-Git {
    # Stderr lines would stop the script under 'Stop' in Windows PowerShell.
    $ErrorActionPreference = 'Continue'
    $out = & git -C $root @args 2>&1
    if ($LASTEXITCODE -ne 0) { Stop-Release "git $args failed:`n$($out -join "`n")" }
    $out
}

# Semver core plus an optional pre-release; build metadata isn't supported.
function ConvertTo-Semver($text) {
    if ($text -notmatch '^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$') { return $null }
    [pscustomobject]@{ Core = [version]"$($Matches[1]).$($Matches[2]).$($Matches[3])"; Pre = $Matches[4] }
}

# True when $a is a higher version than $b. Pre-release labels compare as
# plain strings, which is enough for rc.1 < rc.2.
function Test-Higher($a, $b) {
    if ($a.Core -ne $b.Core) { return $a.Core -gt $b.Core }
    if (-not $a.Pre) { return [bool]$b.Pre }
    if (-not $b.Pre) { return $false }
    [string]::CompareOrdinal($a.Pre, $b.Pre) -gt 0
}

function Get-WorkspaceVersion {
    $text = [IO.File]::ReadAllText($cargoToml)
    if ($text -notmatch '(?m)^\[workspace\.package\][^\[]*?^version = "([^"]+)"') {
        Stop-Release 'no version under [workspace.package] in Cargo.toml'
    }
    $Matches[1]
}

$wanted = ConvertTo-Semver $Version
if (-not $wanted) { Stop-Release "'$Version' isn't a version like 1.2.3 or 1.2.3-rc.1" }

if (Invoke-Git status --porcelain) { Stop-Release 'the working tree has changes; commit or discard them first' }
$current = Invoke-Git branch --show-current
if ($current -ne 'master') { Stop-Release "on '$current'; switch to master first" }

Invoke-Git fetch -q --tags origin | Out-Null
if (Invoke-Git tag --list $tag) { Stop-Release "$tag is already tagged" }
if (Invoke-Git rev-list 'origin/master..master') { Stop-Release 'master has commits origin/master lacks; open a PR for them' }
Invoke-Git merge -q --ff-only origin/master | Out-Null

# The last release is the highest v<semver> tag; with none yet, anything
# from the version in Cargo.toml up can be released.
$released = Invoke-Git tag --list 'v*' | ForEach-Object { ConvertTo-Semver $_.Substring(1) } | Where-Object { $_ }
foreach ($r in $released) {
    if (-not (Test-Higher $wanted $r)) { Stop-Release "$Version isn't higher than the last release v$($r.Core)$(if ($r.Pre) { "-$($r.Pre)" })" }
}

$have = Get-WorkspaceVersion
if (Test-Higher (ConvertTo-Semver $have) $wanted) { Stop-Release "Cargo.toml is already at $have, past $Version" }

if ($have -eq $Version) {
    # Second run, or a first release whose version Cargo.toml already has.
    # Tag the commit on master's first-parent chain that brought in the
    # "Release v<version>" commit (the PR's merge commit, or the squashed
    # commit itself), so merges after it stay out of the release. Without a
    # release commit, tag master as it is.
    $commit = Invoke-Git rev-parse master
    $bump = Invoke-Git log -1 --format=%H --extended-regexp "--grep=^Release $([regex]::Escape($tag))( |$)" master
    if ($bump) {
        $inside = [Collections.Generic.HashSet[string]]@(@(Invoke-Git rev-list --ancestry-path "$bump..master") + $bump)
        $commit = Invoke-Git rev-list --first-parent master | Where-Object { $inside.Contains($_) } | Select-Object -Last 1
    }
    Invoke-Git tag -a $tag -m "Release $tag" $commit | Out-Null
    Invoke-Git push -q origin "refs/tags/$tag" | Out-Null
    Write-Host "Tagged $($commit.Substring(0, 9)) as $tag and pushed it." -ForegroundColor Green
    Write-Host 'The Release workflow now builds the draft release; check it, then publish it on GitHub.'
    exit 0
}

# First run: is a release PR already waiting?
if (Invoke-Git ls-remote --heads origin $branch) {
    Stop-Release "$branch is already on origin: merge its PR, then run this again to tag it"
}

Invoke-Git switch -q -c $branch | Out-Null
try {
    $text = [IO.File]::ReadAllText($cargoToml)
    $text = [regex]::Replace($text, '(?m)(^\[workspace\.package\][^\[]*?^version = ")[^"]+(")', "`${1}$Version`${2}", 'Singleline')
    [IO.File]::WriteAllText($cargoToml, $text)

    # Refreshes only the workspace crates' versions in Cargo.lock.
    Push-Location $root
    try {
        cargo update --workspace --offline --quiet
        if ($LASTEXITCODE -ne 0) { Stop-Release 'cargo update --workspace failed' }
    } finally { Pop-Location }

    Invoke-Git add Cargo.toml Cargo.lock | Out-Null
    Invoke-Git commit -q -m "Release $tag" | Out-Null
    Invoke-Git push -q -u origin $branch | Out-Null

    $body = "Bumps the workspace version to $Version. Once merged, run ``scripts\release.ps1 $Version`` again on master to tag the merge commit $tag."
    & gh pr create --base master --head $branch --title "Release $tag" --body $body
    if ($LASTEXITCODE -ne 0) { Stop-Release "pushed $branch but couldn't open its PR; open it by hand" }
} finally {
    git -C $root switch -q master 2>&1 | Out-Null
}

Write-Host "Opened the release PR for $tag." -ForegroundColor Green
Write-Host "Merge it once CI is green, then run: powershell -File scripts\release.ps1 $Version"
