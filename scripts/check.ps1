# Runs every check CI runs, on the owner's Windows machine (spec §10.4).
# Run it before opening a PR:  powershell -File scripts/check.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Invoke-Step($name, $dir, [scriptblock]$command) {
    Write-Host "==> $name" -ForegroundColor Cyan
    Push-Location (Join-Path $root $dir)
    try {
        & $command
        if ($LASTEXITCODE -ne 0) { throw "$name failed (exit $LASTEXITCODE)" }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path (Join-Path $root 'app/node_modules'))) {
    Invoke-Step 'Install frontend dependencies' 'app' { npm ci }
}
Invoke-Step 'Glossary terms' '.' { node scripts/check-glossary.mjs }
Invoke-Step 'File lengths' '.' { node scripts/check-file-length.mjs }
Invoke-Step 'Build frontend' 'app' { npm run build }
Invoke-Step 'Frontend format' 'app' { npm run format:check }
Invoke-Step 'Angular tests' 'app' { npm test -- --watch=false }
Invoke-Step 'Rust format' '.' { cargo fmt --all --check }
Invoke-Step 'Clippy' '.' { cargo clippy --workspace --all-targets -- -D warnings }
Invoke-Step 'Rust tests' '.' { cargo test --workspace }

Write-Host 'All checks passed.' -ForegroundColor Green
