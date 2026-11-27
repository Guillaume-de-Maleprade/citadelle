# Builds a throwaway repo to measure Citadelle's diff and history speed on
# (#129): a few thousand commits with branches, merges and tags, then a few
# thousand changed lines over many files, half of them staged. Every file
# stays under the 500-line collapse, so every diff shows.
#
#   powershell -File scripts\make-diff-fixture.ps1 [-Path <folder>] [-Commits 3000] [-Files 60]
#
# Re-running rebuilds it from scratch. It only deletes a folder it made
# itself (one holding the .citadelle-fixture marker).

param(
  [string]$Path = (Join-Path (Split-Path $PSScriptRoot -Parent) '..\citadelle-diff-fixture'),
  [int]$Commits = 3000,
  [int]$Files = 60
)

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
# A source-looking line, so the diff has something to highlight.
function Code([string]$file, [int]$n, [string]$tag) {
  "export const ${file}_$n = compute('$tag', $n, { size: $($n * 7 % 97), label: `"line $n of $file`" });"
}

try {
  Invoke-Git init -q -b main
  Invoke-Git config user.name 'Fixture'
  Invoke-Git config user.email 'fixture@example.invalid'
  Invoke-Git config core.autocrlf false

  # History through fast-import: one file per commit on main, a side branch
  # every 50 commits merged back 10 commits later, a tag every 200, and a
  # few branches left open.
  $stream = New-Object System.Text.StringBuilder
  $time = 1700000000
  $mark = 0
  $mainTip = $null
  function Add-Data([string]$text) {
    $bytes = [Text.Encoding]::UTF8.GetByteCount($text)
    [void]$stream.Append("data $bytes`n$text`n")
  }
  function Add-Commit([string]$ref, [string]$message, [string]$from, [string[]]$merges, [string]$file, [string]$content) {
    $script:mark++
    $script:time += 60
    [void]$stream.Append("commit $ref`nmark :$($script:mark)`n")
    [void]$stream.Append("committer Fixture <fixture@example.invalid> $($script:time) +0000`n")
    Add-Data $message
    if ($from) { [void]$stream.Append("from $from`n") }
    foreach ($m in $merges) { [void]$stream.Append("merge $m`n") }
    [void]$stream.Append("M 100644 inline $file`n")
    Add-Data $content
    return ":$($script:mark)"
  }
  $open = @{}
  for ($i = 1; $i -le $Commits; $i++) {
    $file = "history/h$($i % 40).txt"
    $merges = @()
    $mergeFrom = $i - 10
    if ($open.ContainsKey($mergeFrom)) {
      $merges = @($open[$mergeFrom])
      $open.Remove($mergeFrom)
    }
    $message = if ($merges) { "Merge branch 'topic/$mergeFrom'" } else { "Change $file, step $i" }
    $mainTip = Add-Commit 'refs/heads/main' $message $mainTip $merges $file "step $i`n"
    if ($i % 50 -eq 0) {
      $side = $mainTip
      for ($j = 1; $j -le 3; $j++) {
        $side = Add-Commit "refs/heads/topic/$i" "Topic $i, part $j" $side @() "topic/t$i.txt" "part $j`n"
      }
      # Most topics merge back; every fifth stays open as a branch.
      if ($i % 250 -ne 0) { $open[$i] = $side }
    }
    if ($i % 200 -eq 0) {
      [void]$stream.Append("reset refs/tags/v$($i / 200).0`nfrom $mainTip`n`n")
    }
  }
  $streamFile = Join-Path ([IO.Path]::GetTempPath()) 'citadelle-fixture.fi'
  [IO.File]::WriteAllText($streamFile, $stream.ToString())
  cmd /c "git fast-import --quiet < `"$streamFile`""
  if ($LASTEXITCODE) { throw 'git fast-import failed' }
  Remove-Item $streamFile
  Invoke-Git checkout -q -f main

  # Working copy: $Files source files of 120 lines, committed, then about
  # every third line changed. The first half of the files is staged.
  Set-Content $marker '' -NoNewline
  Write-File '.gitignore' @('.citadelle-fixture')
  for ($f = 0; $f -lt $Files; $f++) {
    Write-File "src/module$f.ts" (1..120 | ForEach-Object { Code "m$f" $_ 'base' })
  }
  Invoke-Git add -A
  Invoke-Git commit -q -m 'Add the source modules'
  for ($f = 0; $f -lt $Files; $f++) {
    $lines = 1..120 | ForEach-Object {
      if ($_ % 3 -eq 0) { Code "m$f" $_ 'edited' } elseif ($_ % 17 -eq 0) { $null } else { Code "m$f" $_ 'base' }
    }
    $lines = @($lines | Where-Object { $_ -ne $null }) + (1..8 | ForEach-Object { Code "m$f" (200 + $_) 'new' })
    Write-File "src/module$f.ts" $lines
    if ($f -lt $Files / 2) { Invoke-Git add "src/module$f.ts" }
  }

  $log = (git rev-list --count --all)
  $changed = @(git diff --numstat) + @(git diff --cached --numstat) |
    ForEach-Object { $added, $removed, $null = $_ -split "`t"; [int]$added + [int]$removed } |
    Measure-Object -Sum
  Write-Host "Fixture ready at $Path"
  Write-Host "  $log commits, $($changed.Sum) changed lines over $Files files ($($Files / 2) staged)"
} finally {
  Pop-Location
}
