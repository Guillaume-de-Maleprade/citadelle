<img src="assets/icon.svg" width="64" height="64" alt="">

# Citadelle

Created in [T3 Code](https://t3.codes).

## Develop

Needs Rust (stable), Node 24 and Git 2.40+ on PATH. The spec is [`docs/spec/v1.md`](docs/spec/v1.md).

```bat
cd app
npm ci
npm run tauri dev
```

Before opening a PR, run every check CI runs:

```bat
powershell -File scripts\check.ps1
```
