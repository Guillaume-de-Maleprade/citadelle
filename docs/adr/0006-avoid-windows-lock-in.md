# Avoid Windows lock-in

Version 1 ships on Windows 11 only, but it should not depend on Windows where a cross-platform option exists. A later macOS or Linux build should not need its look or behaviour redone. Fonts are the first case. The spec called for Windows system fonts only: Segoe UI Variable, Sitka and Cascadia Code. These were hard to read and do not exist on other systems. We now bundle Inter for UI text and headings and Fira Code for code. Both use the SIL Open Font License 1.1 and are vendored as pinned woff2 files in the startup bundle (issue #85).

## Considered Options

- **Keep Windows system fonts.** No bundle cost and native ClearType rendering. Rejected: the faces were the readability problem, and they lock the look to Windows.
- **List Inter and Fira Code first, falling back to system fonts.** No bundling. Rejected: the look would change with whatever the machine has installed.
- **Bundle only a Latin subset.** About 40% smaller. Rejected: Greek and Cyrillic in commit messages and file names would drop to a fallback font.

## Consequences

- Shipping the two fonts adds about 500 KB, and their OFL notices go in `THIRD-PARTY-NOTICES.txt`.
- The Sitka serif accent is gone. `--head` stays in the CSS surface but defaults to Inter at weight 600.
- Windows-only pieces that remain, such as `clip`, `start`, `wt` and Job Objects, stay for now. A new feature reaches for a cross-platform option first.
