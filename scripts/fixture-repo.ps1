# Builds a throwaway repo to try Citadelle on: a few commits and branches,
# then every kind of change the changes pane shows.
#
#   powershell -File scripts\fixture-repo.ps1 [-Path <folder>]
#
# Re-running rebuilds it from scratch. It only deletes a folder it made
# itself (one holding the .citadelle-fixture marker).

param([string]$Path = (Join-Path (Split-Path $PSScriptRoot -Parent) '..\citadelle-fixture'))

$ErrorActionPreference = 'Stop'
$Path = [IO.Path]::GetFullPath($Path)
$marker = Join-Path $Path '.citadelle-fixture'

if (Test-Path $Path) {
  if (-not (Test-Path $marker)) { throw "$Path exists and is not a fixture repo; pick another -Path." }
  Remove-Item -Recurse -Force $Path
}
New-Item -ItemType Directory -Force $Path | Out-Null
Push-Location $Path

function Invoke-Git { git @args; if ($LASTEXITCODE) { throw "git $args failed" } }
function Write-File([string]$name, [string[]]$lines) {
  $full = Join-Path $Path $name
  New-Item -ItemType Directory -Force (Split-Path $full) | Out-Null
  [IO.File]::WriteAllText($full, (($lines -join "`n") + "`n"))
}
function Lines([string]$prefix, [int]$count) { 1..$count | ForEach-Object { "$prefix line $_" } }

try {
  Invoke-Git init -q -b main
  Invoke-Git config user.name 'Fixture'
  Invoke-Git config user.email 'fixture@example.invalid'
  Invoke-Git config core.autocrlf false
  Set-Content $marker '' -NoNewline
  Write-File '.gitignore' @('.citadelle-fixture')

  # History: three commits on main, two branches, one folder of branches.
  Write-File 'README.md' @('# Fixture', '', 'A repo to try Citadelle on.')
  Write-File 'src/app.ts' (Lines 'app' 40)
  Write-File 'src/util.ts' (Lines 'util' 30)
  Write-File 'src/old-name.ts' (Lines 'renamed' 12)
  Write-File 'docs/guide.md' (Lines 'guide' 25)
  Write-File 'config.json' @('{', '  "name": "fixture",', '  "debug": false', '}')
  Write-File 'obsolete.txt' @('to be deleted')
  Invoke-Git add -A; Invoke-Git commit -q -m 'Initial commit'

  Write-File 'src/api.ts' (Lines 'api' 20)
  Invoke-Git add -A; Invoke-Git commit -q -m 'Add the API module'
  Invoke-Git branch feature/login
  Invoke-Git branch feature/search

  Write-File 'CHANGELOG.md' @('# Changelog', '', '- First release')
  Invoke-Git add -A; Invoke-Git commit -q -m 'Start the changelog'
  Invoke-Git branch fix/typo

  # Staged: a modified file, a new file, a rename.
  $readme = Get-Content README.md
  Write-File 'README.md' ($readme + @('', '## Usage', '', 'Open it in Citadelle.'))
  Write-File 'src/new-feature.ts' (Lines 'feature' 8)
  Invoke-Git mv src/old-name.ts src/new-name.ts
  Invoke-Git add README.md src/new-feature.ts

  # Unstaged: several files, some with several hunks.
  $app = Lines 'app' 40
  $app[2] = 'app line 3 (edited)'
  $app[19] = 'app line 20 (edited)'
  $app[36] = 'app line 37 (edited)'
  Write-File 'src/app.ts' $app

  $util = [Collections.Generic.List[string]](Lines 'util' 30)
  $util.Insert(5, 'util inserted A')
  $util.Insert(6, 'util inserted B')
  $util.RemoveAt(24)
  Write-File 'src/util.ts' $util

  $api = Lines 'api' 20
  $api[0] = 'api line 1 (edited)'
  Write-File 'src/api.ts' $api

  Write-File 'docs/guide.md' ((Lines 'guide' 25) + (Lines 'guide appendix' 6))
  Write-File 'config.json' @('{', '  "name": "fixture",', '  "debug": true,', '  "port": 8080', '}')
  Remove-Item obsolete.txt

  # README is split: staged above, one more unstaged edit on top.
  Add-Content README.md 'An unstaged line too.'

  # Untracked: text and binary.
  Write-File 'notes/todo.md' @('- try staging', '- try discarding', '- try line picks')
  Write-File 'scratch.txt' @('untracked scratch file')
  [IO.File]::WriteAllBytes((Join-Path $Path 'logo.bin'), [byte[]](0..255))
} finally {
  Pop-Location
}

Write-Host "Fixture repo ready: $Path"
git -C $Path status --short
