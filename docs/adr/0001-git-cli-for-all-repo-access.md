# The git CLI for all repo access

The client reads and changes the repo only by running the user's installed `git` (2.40 or newer, found on PATH), behind one Rust module. It uses no Git library. We chose this over `git2` (libgit2) and `gix` (gitoxide) because only the CLI behaves exactly like the terminal: hooks, LFS and custom filters, credential helpers, and `core.longpaths` all just work. That matters because version 1 must replace the terminal for its owner. `gix` cannot stage hunks or push yet, and `git2` needs a C build and skips hooks and external filters.

## Consequences

- Each git launch costs about 20 ms, so every view uses a small, fixed number of git processes and parses only `-z` / porcelain output.
- Hunks and lines are staged by piping a patch to `git apply --cached`.
- If a read view later measures slow, `gix` may replace it behind the same module. The write path stays on the CLI.
