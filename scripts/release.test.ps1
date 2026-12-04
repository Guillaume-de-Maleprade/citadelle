# Tests scripts\release.ps1 against a scratch clone whose remote is a local
# bare repo, with a fake `gh` on PATH, so nothing reaches GitHub:
#
#   powershell -File scripts\release.test.ps1
#
# Needs git and cargo (the lockfile refresh runs offline). Takes ~30 s.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$script:failures = 0

function Assert($condition, $message) {
    if ($condition) { Write-Host "  ok   $message" -ForegroundColor Green }
    else { Write-Host "  FAIL $message" -ForegroundColor Red; $script:failures++ }
}

function Invoke-Git {
    # Stderr lines would stop the script under 'Stop' in Windows PowerShell.
    $ErrorActionPreference = 'Continue'
    $out = & git @args 2>&1
    if ($LASTEXITCODE -ne 0) { throw "git $args failed: $out" }
    $out
}

# A clone of the committed repo, with the working copies of the release scripts committed
# on master and pushed to a bare remote. Returns the clone's path.
function New-Scratch {
    $dir = Join-Path ([IO.Path]::GetTempPath()) "citadelle-release-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory $dir | Out-Null
    $bare = Join-Path $dir 'remote.git'
    $work = Join-Path $dir 'work'
    Invoke-Git init -q --bare -b master $bare | Out-Null
    Invoke-Git clone -q --no-hardlinks $root $work | Out-Null
    Push-Location $work
    try {
        Invoke-Git checkout -q -B master | Out-Null
        foreach ($name in 'release.ps1', 'workspace-version.ps1') {
            Copy-Item (Join-Path $PSScriptRoot $name) "scripts\$name" -Force
            Invoke-Git -c core.autocrlf=true add "scripts/$name" | Out-Null
        }
        Invoke-Git -c user.name=t -c user.email=t@t commit -q --allow-empty -m 'Test: working copy of the release scripts' | Out-Null
        Invoke-Git remote set-url origin $bare | Out-Null
        Invoke-Git push -q origin master | Out-Null
        Invoke-Git fetch -q origin | Out-Null
        Invoke-Git branch -q -u origin/master | Out-Null
        Invoke-Git config user.name t | Out-Null
        Invoke-Git config user.email t@t | Out-Null
    } finally { Pop-Location }
    $fake = Join-Path $dir 'bin'
    New-Item -ItemType Directory $fake | Out-Null
    Set-Content (Join-Path $fake 'gh.cmd') "@echo %*>>`"%~dp0gh.log`"" -Encoding ascii
    $work
}

# Runs release.ps1 in the clone; returns its exit code, prints its output.
function Invoke-Release($work, [string[]]$arguments) {
    $fake = Join-Path (Split-Path $work) 'bin'
    $saved = $env:PATH
    $ErrorActionPreference = 'Continue'
    $env:PATH = "$fake;$env:PATH"
    Push-Location $work
    try {
        $out = & powershell -NoProfile -ExecutionPolicy Bypass -File scripts\release.ps1 @arguments 2>&1
        $code = $LASTEXITCODE
    } finally { Pop-Location; $env:PATH = $saved }
    $out | ForEach-Object { Write-Host "       | $_" -ForegroundColor DarkGray }
    $code
}

function Get-GhLog($work) {
    $log = Join-Path (Split-Path $work) 'bin\gh.log'
    if (Test-Path $log) { Get-Content $log -Raw } else { '' }
}

function Get-RemoteFile($work, $ref, $path) {
    (Invoke-Git -C $work show "${ref}:$path") -join "`n"
}

function Get-RemoteBranches($work) {
    Invoke-Git -C $work ls-remote --heads origin | ForEach-Object { ($_ -split "`t")[1] }
}

$scratch = @()
try {
    Write-Host '==> Refuses on a dirty tree'
    $work = New-Scratch; $scratch += $work
    Add-Content (Join-Path $work 'README.md') 'dirty'
    $code = Invoke-Release $work '0.2.0'
    Assert ($code -ne 0) 'exits non-zero'
    Assert (-not ((Get-RemoteBranches $work) -match 'release/')) 'pushes no release branch'
    Assert ((Get-GhLog $work) -eq '') 'opens no PR'

    Write-Host '==> Refuses a version that is not higher than the last release'
    $work = New-Scratch; $scratch += $work
    Invoke-Git -C $work tag -a v0.1.0 -m 'Release v0.1.0' | Out-Null
    Invoke-Git -C $work push -q origin v0.1.0 | Out-Null
    foreach ($v in '0.1.0', '0.0.9', '0.1.0-rc.1', 'nonsense') {
        $code = Invoke-Release $work $v
        Assert ($code -ne 0) "refuses $v"
    }
    Assert (-not ((Get-RemoteBranches $work) -match 'release/')) 'pushes no release branch'

    Write-Host '==> Refuses off master'
    Invoke-Git -C $work checkout -q -b feat/x | Out-Null
    $code = Invoke-Release $work '0.2.0'
    Assert ($code -ne 0) 'exits non-zero'

    Write-Host '==> First release: Cargo.toml already has the version, so it tags master'
    $work = New-Scratch; $scratch += $work
    $head = Invoke-Git -C $work rev-parse HEAD
    $code = Invoke-Release $work '0.1.0'
    Assert ($code -eq 0) 'exits 0'
    Assert ((Invoke-Git -C $work ls-remote --tags origin 'refs/tags/v0.1.0^{}') -match "^$head") 'v0.1.0 on the remote points at master'
    Assert ((Get-GhLog $work) -eq '') 'opens no PR'

    Write-Host '==> Bumps the version on a release branch and opens a PR'
    $work = New-Scratch; $scratch += $work
    $code = Invoke-Release $work '0.2.0'
    Assert ($code -eq 0) 'exits 0'
    Assert ((Get-RemoteBranches $work) -contains 'refs/heads/release/v0.2.0') 'pushes release/v0.2.0'
    $toml = Get-RemoteFile $work 'origin/release/v0.2.0' 'Cargo.toml'
    Assert ($toml -match '(?m)^\[workspace\.package\][^\[]*^version = "0\.2\.0"') 'Cargo.toml [workspace.package] version is 0.2.0'
    $lock = Get-RemoteFile $work 'origin/release/v0.2.0' 'Cargo.lock'
    foreach ($crate in 'citadelle-app', 'citadelle-cli', 'citadelle-core', 'citadelle-git') {
        Assert ($lock -match "name = `"$crate`"\r?\nversion = `"0\.2\.0`"") "Cargo.lock has $crate 0.2.0"
    }
    $before = Get-RemoteFile $work 'origin/master' 'Cargo.lock'
    $changed = @(Compare-Object ($before -split "`n") ($lock -split "`n")).Count
    Assert ($changed -eq 8) "Cargo.lock changes only the four workspace versions ($changed lines differ)"
    Assert ((Invoke-Git -C $work log -1 --format=%s origin/release/v0.2.0) -eq 'Release v0.2.0') 'commit is "Release v0.2.0"'
    $gh = Get-GhLog $work
    Assert ($gh -match 'pr create' -and $gh -match '--base master' -and $gh -match '--head release/v0.2.0') 'opens a PR from release/v0.2.0 into master'
    Assert ((Invoke-Git -C $work branch --show-current) -eq 'master') 'leaves the clone on master'
    Assert (-not (Invoke-Git -C $work status --porcelain)) 'leaves the tree clean'
    Assert (-not (Invoke-Git -C $work ls-remote --tags origin)) 'pushes no tag yet'

    Write-Host '==> Re-run before the PR is merged: says to merge it first'
    $code = Invoke-Release $work '0.2.0'
    Assert ($code -ne 0) 'exits non-zero'
    Assert (-not (Invoke-Git -C $work ls-remote --tags origin)) 'pushes no tag'

    Write-Host '==> Re-run after the PR is merged: tags the merge commit'
    # Merge the PR on the "server", then land another change after it.
    Invoke-Git -C $work merge -q --no-ff -m 'Merge #1: Release v0.2.0' origin/release/v0.2.0 | Out-Null
    $merge = Invoke-Git -C $work rev-parse HEAD
    Invoke-Git -C $work commit -q --allow-empty -m 'Later change' | Out-Null
    Invoke-Git -C $work push -q origin master | Out-Null
    Invoke-Git -C $work reset -q --hard 'HEAD~2' | Out-Null
    $code = Invoke-Release $work '0.2.0'
    Assert ($code -eq 0) 'exits 0'
    $tag = Invoke-Git -C $work ls-remote --tags origin 'refs/tags/v0.2.0^{}'
    Assert ($tag -match "^$merge") 'v0.2.0 on the remote points at the merge commit'
    Assert ((Invoke-Git -C $work cat-file -t v0.2.0) -eq 'tag') 'the tag is annotated'

    Write-Host '==> Re-run after tagging: refuses'
    $code = Invoke-Release $work '0.2.0'
    Assert ($code -ne 0) 'exits non-zero'

    Write-Host '==> A squash-merged release PR: tags the squashed commit'
    $work = New-Scratch; $scratch += $work
    $code = Invoke-Release $work '0.3.0'
    Assert ($code -eq 0) 'opens the PR'
    Invoke-Git -C $work merge -q --squash origin/release/v0.3.0 | Out-Null
    Invoke-Git -C $work commit -q -m 'Release v0.3.0 (#2)' | Out-Null
    $squash = Invoke-Git -C $work rev-parse HEAD
    Invoke-Git -C $work commit -q --allow-empty -m 'Later change' | Out-Null
    Invoke-Git -C $work push -q origin master | Out-Null
    Invoke-Git -C $work reset -q --hard 'HEAD~2' | Out-Null
    $code = Invoke-Release $work '0.3.0'
    Assert ($code -eq 0) 'exits 0'
    Assert ((Invoke-Git -C $work ls-remote --tags origin 'refs/tags/v0.3.0^{}') -match "^$squash") 'v0.3.0 points at the squashed commit'
} finally {
    foreach ($w in $scratch) { Remove-Item -Recurse -Force (Split-Path $w) -ErrorAction SilentlyContinue }
}

if ($script:failures) { Write-Host "$script:failures assertion(s) failed." -ForegroundColor Red; exit 1 }
Write-Host 'All release script tests passed.' -ForegroundColor Green
