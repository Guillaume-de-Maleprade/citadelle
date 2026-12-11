# Citadelle

## Project status

Work in progress, with no released users yet. Breaking changes are fine: config and app-state formats, defaults, commands and APIs can change without migrations or backward compatibility.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues on `Guillaume-de-Maleprade/citadelle` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

Start an issue automatically only when its project board Status is **Todo**. When you start one, first set its Status to **In Progress**. Commands: **Project board status** in `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, unchanged: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Working in the repo

- Launch the app with `scripts/run-app.ps1` (header lists its flags); build the standalone exe with `scripts/build-release.ps1` (incremental; never a plain `cargo build --release`); zip both exes with the README for download with `scripts/package-release.ps1` (`package` skill); run every CI check with `scripts/check.ps1`.
- `docs/spec/v1.md` is over 100 KB: list its headings with `grep -n "^#"` and read only the sections the task names.
