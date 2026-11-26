# Pinned icon packs, with the pack's own aliases

An unknown icon name is a config error, which rejects the whole config file, so an icon pack that drops or renames a name would make user and repo files stop loading after an app update. We vendor each icon pack at a pinned version, accept the pack's own alias names alongside its current names, and upgrade a pack by hand. A typo in a pack icon stays a config error, like every other icon rule.

## Considered Options

- **An unknown name inside a known pack is a warning that falls back to the play triangle.** Rejected: it would be the only icon rule that does not reject the file, and typos would go unnoticed.
- **Keep it a config error and accept the breakage on upgrade.** Rejected: an app update must not break a repo file that everyone who clones the repo shares.

ADR 0005 makes Lucide the client's only icon set and drops the `pack:` prefix; pinning and aliases, as decided here, still apply.
