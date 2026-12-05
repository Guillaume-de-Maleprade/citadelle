# Contributing to Citadelle

This file is for people who build, test or release Citadelle. To use the app, see the [README](README.md).

## Develop

Needs rustup (the Rust version is pinned in `rust-toolchain.toml`), Node 24 and Git 2.40+ on PATH. The spec is [`docs/spec/v1.md`](docs/spec/v1.md).

```bat
cd app
npm ci
npm run tauri dev
```

Once per clone, turn on the repo's git hooks (they block commits on `master`):

```bat
git config core.hooksPath .githooks
```

To get a repo to try the app on (branches, staged, unstaged and untracked
changes), build `..\citadelle-fixture`; re-run it to reset:

```bat
powershell -File scripts\fixture-repo.ps1
```

To launch the app for a smoke check or screenshots, with a throwaway
`APPDATA` and WebView2 debugging on port 9222 (`-Release` for a standalone
exe, `-Stop` to close it):

```bat
powershell -File scripts\run-app.ps1 -Repo ..\citadelle-fixture
```

Before opening a PR, run every check CI runs:

```bat
powershell -File scripts\check.ps1
```

## Cut a release

From a clean, up-to-date `master`, run the release script twice with the
same version:

```bat
powershell -File scripts\release.ps1 0.2.0
```

1. The first run bumps the workspace version in `Cargo.toml` and
   `Cargo.lock` on a `release/v0.2.0` branch and opens its PR.
2. Merge that PR once CI is green, then run the same command again: it tags
   the merge commit `v0.2.0` and pushes the tag. (When `Cargo.toml` already
   has the version, as for 0.1.0, this first run tags `master` directly.)
3. The Release workflow builds the installer and the portable zip and attaches
   them to a **draft** release with GitHub's generated notes, plus the in-app
   updater's files: the installer's `.sig` and `latest.json`. Check it on the
   Releases page and publish it; nothing reaches users before that. Once
   published, installed copies offer the update at their next launch. The
   update prompt shows the notes as they were when the draft was made:
   after editing them, rerun the workflow's job or fix `latest.json` by hand.

The script refuses on a dirty tree, off `master`, and on a version that isn't
higher than the last release. Its tests run against a scratch clone, with no
GitHub access: `powershell -File scripts\release.test.ps1`.

## Test the updater locally

The updater reads `latest.json` from this repo's latest release.
`CITADELLE_UPDATE_URL` points it elsewhere, e.g. at a local static server.
Plain `http` and a test key need a build-time override (`TAURI_CONFIG`) that
the shipped config never has; never ship a build made with it.

1. Make a throwaway key:
   `cd app && npx tauri signer generate -w %TEMP%\upd\test.key -p testpw --ci`
2. In PowerShell, build the old version with the override, faking its version
   number, and install it:

   ```powershell
   $pub = (Get-Content $env:TEMP\upd\test.key.pub -Raw).Trim()
   $env:TAURI_CONFIG = @{ version = '0.0.1'; plugins = @{ updater = @{ pubkey = $pub; dangerousInsecureTransportProtocol = $true } } } | ConvertTo-Json -Compress -Depth 5
   powershell -File scripts\build-release.ps1
   Copy-Item target\release\bundle\nsis\*-setup.exe $env:TEMP\upd\old-setup.exe
   & $env:TEMP\upd\old-setup.exe /S
   ```

3. Build the new version, signed with the test key, and serve it with its
   `latest.json`:

   ```powershell
   $env:TAURI_CONFIG = @{ plugins = @{ updater = @{ pubkey = $pub; dangerousInsecureTransportProtocol = $true } } } | ConvertTo-Json -Compress -Depth 5
   $env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content $env:TEMP\upd\test.key -Raw).Trim()
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = 'testpw'
   powershell -File scripts\build-release.ps1
   mkdir $env:TEMP\upd\serve; Copy-Item target\release\bundle\nsis\*-setup.exe* $env:TEMP\upd\serve
   $exe = (Get-ChildItem $env:TEMP\upd\serve\*-setup.exe).FullName
   powershell -File scripts\updater-manifest.ps1 -Version 0.1.0 -Installer $exe -Url "http://127.0.0.1:8765/$(Split-Path -Leaf $exe)" -Out $env:TEMP\upd\serve\latest.json
   python -m http.server 8765 --bind 127.0.0.1 -d $env:TEMP\upd\serve
   ```

4. In another terminal, start the installed old version:

   ```bat
   set CITADELLE_UPDATE_URL=http://127.0.0.1:8765/latest.json
   %LOCALAPPDATA%\Citadelle\citadelle-app.exe
   ```

   The update prompt shows; Install and restart relaunches it on the new
   version (the log file names the version that started). Flip a byte of the
   served installer to see the update refused.
5. Uninstall the test copy (`%LOCALAPPDATA%\Citadelle\uninstall.exe /S`) and
   rebuild without the override before packaging anything.
