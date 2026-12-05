<img src="assets/icon.svg" width="64" height="64" alt="">

# Citadelle

A minimal desktop Git client where every button and context-menu entry is an action you define.

![Citadelle with a repo open: the branch tree, the history and the staged and unstaged changes](assets/screenshot.png)

## Download

**[Download the latest release](https://github.com/Guillaume-de-Maleprade/citadelle/releases/latest)** for Windows 11: the installer (`-setup.exe`) or the portable zip. Git 2.40 or later must be on PATH.

The installed app checks for updates at each launch and offers them in the update prompt.

## Features

- **Actions:** each button and menu entry runs a command you write in a TOML config file. Put an action in the toolbar, the command palette, the commit box or a context menu. Variables fill the command from the selection, and inputs ask for values just before the run.
- **Repo files:** a repo file commits actions for everyone who clones the repo. Its actions run only after you trust the file.
- **Action editor, CLI and MCP server:** change actions in the window, from the `citadelle` command, or from an AI agent.
- **Git client:** history, commit details, unified or split diffs, staging by file, hunk or line, and a commit box.
- **Branch tree:** local branches, remotes, tags, stashes and worktrees, with pinned branches at the top.
- **Tabs:** one working tree per tab, several open at once.
- **Keyboard:** a command palette that also switches branches, shortcuts for your actions, and a repo switcher.
- **CSS snippets:** restyle the window with your own stylesheets, and switch each one on or off in Settings.

The terms above are defined in [`GLOSSARY.md`](GLOSSARY.md).

## Contributing

To build, test or release Citadelle, see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

Citadelle is released under the [MIT license](LICENSE). The vendored fonts and icons keep their own licenses: see [`assets/THIRD-PARTY-NOTICES.txt`](assets/THIRD-PARTY-NOTICES.txt).

Created in [T3 Code](https://t3.codes).
