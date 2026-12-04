<img src="assets/icon.svg" width="64" height="64" alt="">

# Citadelle

Created in [T3 Code](https://t3.codes).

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
   them to a **draft** release with GitHub's generated notes. Check it on the
   Releases page and publish it; nothing reaches users before that.

The script refuses on a dirty tree, off `master`, and on a version that isn't
higher than the last release. Its tests run against a scratch clone, with no
GitHub access: `powershell -File scripts\release.test.ps1`.
