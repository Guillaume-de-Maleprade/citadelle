# Coding standards

Read during review. Each rule is a judgement call; mechanical rules live in `scripts/check.ps1` (formatting, clippy, glossary terms in identifiers), so a review spends no time on them.

Report a breach as a **violation** when it breaks a rule below, and as a **smell** when it only leans toward one.

## Architecture

- **The spec's process shape holds.** `docs/spec/v1.md` §2 is the source: which crate owns what, no channel between the console binary and the app, one typed Tauri command layer. Code in the wrong crate is a violation even when it compiles, such as OS plumbing in `citadelle-core`.
- **One reload path.** The app reloads config only through its file watcher, its own saves included. A direct reload, or emitting a view built from a mix of fresh and stale state after a save, is a second path.

## Domain language

- **Glossary terms everywhere.** `scripts/check-glossary.mjs` catches multi-word avoided terms in identifiers. Prose is the reviewer's: comments, UI strings, test names and single-word avoided terms ("revision", "key") must use the glossary's term.

## Shape of the code

- **One definition per fact.** Adding a field or a kind should mean editing one definition, with the rest derived from it. A hand-kept list that must match another (a key list in TypeScript, a `same_fields` in Rust) is a smell; a new one in the diff is a violation unless a comment names its twin.
- **Behaviour on the type.** The same `match` on an enum in several functions belongs as a method on that enum.
- **Shared code between the CLI and the MCP server.** Both front the same operations; a helper or output struct copied between them is a smell.
- **Named parameters.** More than four parameters, a `#[allow(clippy::too_many_arguments)]`, or trailing optional arguments call for a struct of options.
- **Typed kinds.** A kind held as a plain string is parsed into an enum at the edge, and an unknown value is an error, not a silent default.
- **Files by concern.** A file past about 500 lines usually holds more than one concern; say which split would help. `scripts/check-file-length.mjs` fails on the count; a raised count in `scripts/file-length-baseline.json` is a length the author asks you to accept.
