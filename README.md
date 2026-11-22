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
