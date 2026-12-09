---
status: accepted
---

# Action commands run in Git for Windows' sh

Every action command, built-in or custom, runs as `sh -c "<resolved command>"` in the repo folder. On Windows, `sh.exe` is the one that ships with Git for Windows, and runs set `MSYS_NO_PATHCONV=1` (spec §4, §9.1). There is one syntax for all actions and all platforms, and there is no `shell` field. Issue #6 made the decision but did not record a reason. Issue #233 found built-ins with mixed syntax, so this record states the rule and its reasons.

The reasons:

- `sh` comes with Git for Windows, which Citadelle already requires (ADR 0001). It adds no install step.
- POSIX single-quote quoting makes `${var}` substitution safe for every value. `cmd.exe` has no quoting rule that is safe for all values.
- The same command runs on macOS and Linux (ADR 0006).
- Git aliases, Git hooks and other Git clients use the same syntax, so a user can copy a command from them.
- Shell logic (`&&`, `|`, `$(…)`) does the work of a template language, so actions need no language of their own.

## Considered Options

- **A `shell` field per action.** Rejected: every action would need a quoting rule per shell, and the editor, tooltip and MCP tools would need to show which one applies.
- **`cmd.exe`.** Rejected: it has no safe quoting for substituted values, and it exists only on Windows.
- **PowerShell.** Rejected: it starts slowly, its quoting differs between versions, and Windows PowerShell does not exist on macOS or Linux.
- **A different shell per platform.** Rejected: one action file could not work on every platform.

## Consequences

- Commands use Unix syntax: `printf`, `&&`, `|`, single quotes, forward slashes.
- Windows programs called from `sh` take Windows switch syntax, such as `cmd /c` and not `cmd //c`. Path conversion is off, so `//c` reaches `cmd` unchanged, and `cmd` ignores it and waits as an interactive prompt.
- Windows-only programs (`clip`, `start`, `wt`) remain in built-ins, as ADR 0006 allows.
- The MCP `add_action` and `update_action` tools and the glossary state that the command runs in POSIX `sh`. Spec §6.1 links to this record.
