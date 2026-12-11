# Citadelle

A minimal desktop Git client where every button and context-menu entry is a user-defined action.

## Language

**Action**:
A user-defined command the client can run in the open repo, identified by a stable id and shown under a label in one or more places. Its command runs in POSIX `sh` (Git for Windows' `sh` on Windows), see ADR 0008.
_Avoid_: Custom command, custom action, button

**Action id**:
The short, never-changing name that identifies an action across config files, the CLI and the MCP server.
_Avoid_: Action name, key

**Label**:
The text that names an action wherever it appears; free to change without affecting its identity. A button can hide it, and the label then shows only in the button's tooltip.
_Avoid_: Title, name

**Description**:
The one line of text that explains what an action does, shown in its tooltip above the command it runs.
_Avoid_: Help text, tooltip (the tooltip also shows the command and shortcut)

**Icon**:
The small picture an action shows beside its label, picked by its Lucide name (or one of Lucide's aliases), the one icon set the client ships; an action without one shows a plain play triangle.
_Avoid_: Glyph, image, symbol

**Layout**:
How an action's button arranges its icon and label: icon left of the label, icon right of it, or icon only.
_Avoid_: Display, style, icon position

**Settings window**:
The separate window, owned by the main window, where the user changes the client's settings, one settings section at a time.
_Avoid_: Settings dialog, preferences, options

**Settings section**:
One page of the Settings window, picked from the list on its left: Appearance, History, Diffs, Tabs, Branch tree, Actions, CSS snippets, Command line or About.
_Avoid_: Tab (that is an open working tree), panel, category

**Theme**:
The client's colours, light or dark; set to _System_ (the default), it follows the OS light or dark setting as it changes. Chosen only in the Settings window.
_Avoid_: Mode, color scheme (except the CSS `color-scheme` names), appearance (that is a settings section)

**Diffs section**:
The settings section for the Diff view, whose choice is saved in app state rather than the config.
_Avoid_: Layout section, view settings

**Place**:
A spot in the window where an action can appear: the toolbar, the command palette, the commit box, or the context menu of a commit, the working directory, a file or a branch.
_Avoid_: Scope, context, location, target

**Variable**:
A `${name}` token in an action's command, filled from the current selection or from an input just before the run.
_Avoid_: Placeholder, parameter, token

**Selection**:
The commits, files or branch the user has picked in the window, which decides which variables can be filled.

**Input**:
A value an action asks the user for in a dialog just before it runs, then usable as a variable in its command.
_Avoid_: Prompt, parameter, control

**Disabled action**:
An action switched off in config: still listed and editable wherever actions are edited, but shown nowhere else and never runnable.
_Avoid_: Hidden action, inactive action

**Greyed-out**:
The state of an action that appears in a place but cannot run for the current selection, because a variable cannot be filled, too many items are selected, or another run is going.
_Avoid_: Disabled (that is a different thing)

**Multi action**:
An action that accepts several selected items at once, its plural variables expanding to all of them.

**Run**:
One execution of an action, or of one of the client's own multi-step writes, from its start to its end: done, failed (non-zero exit), cancelled or timed out. It owns every program its command starts: when it ends, everything still going is stopped. Only one run goes at a time per tab.
_Avoid_: Job, task, execution

**Detached action**:
An action whose command is started and then left alone: its run ends once the command has started, and the client never stops what it started, keeps no output and offers no cancel.
_Avoid_: Background action, fire-and-forget, daemon

**Action editor**:
The dialog for creating or changing one action: its fields, a preview of the resolved command for the selection, a Test button that runs it, and its history of config changes.
_Avoid_: Action form, settings

**Command palette**:
The searchable list, opened from the keyboard, of every action placed there and every command the window itself offers, run against the selection made before it opened.
_Avoid_: Command bar, quick open, launcher

**Reserved key**:
A key combination the window keeps for its own commands; no action can take it, and it is not rebindable.
_Avoid_: System shortcut, default shortcut

**Shortcut clash**:
Two actions, or an action and a reserved key, claiming the same key combination; one keeps it and the other's shortcut is ignored with a warning.
_Avoid_: Conflict (that means a merge conflict)

**Actions list**:
The list of every action, disabled ones and those with no place included, grouped by config file; picking one opens the action editor.
_Avoid_: Action manager

**AI action**:
An action marked as calling an AI agent; it shows and runs only while the user has turned AI actions on.
_Avoid_: Agent action, smart action

**Built-in action**:
An action shipped with the client, layered underneath the user file; changed or switched off by naming its action id in a config file, never by copying it.
_Avoid_: Predefined action, default action

**User file**:
The config file for one person across all their repos; holds their actions and settings.
_Avoid_: Global config, settings file

**CSS snippet**:
A personal stylesheet for customizing Citadelle's appearance, enabled or disabled independently of other snippets in Settings.
_Avoid_: User stylesheet, user file (that holds actions and settings), repo theme

**Snippet suspension**:
A saved switch in Settings that removes all CSS snippet styling until resumed, across restarts, while each snippet keeps its own enabled choice and its place in the order.
_Avoid_: Disable all (that would change each snippet's choice), safe mode

**Startup bypass**:
Starting Citadelle with `--no-snippets`, so that session applies no CSS snippet and the launch saves nothing; the recovery path when a snippet makes the main window unusable before Settings can be reached. The Settings window itself never applies a snippet, so Suspend all snippets stays reachable there.
_Avoid_: Safe mode, snippet suspension (that one is saved)

**Repo file**:
The config file committed at the root of a repo; holds actions shared by everyone who clones it.
_Avoid_: Project config, local config

**Override**:
A config entry that names an existing action id and sets only the fields it changes; the action's other fields come from the layer underneath.
_Avoid_: Merge, patch

**Config change**:
One recorded edit to an action in a config file, holding the action's state before and after, so that edit can be undone on its own.
_Avoid_: Change (alone: that means edits in the working directory), revision, history entry

**Parse error**:
A config file that is not well-formed, so nothing in it can be read; the whole file is rejected.
_Avoid_: Syntax error, invalid config

**Config error**:
A well-formed config file holding an action or setting that breaks a rule, such as an unknown place or a missing field; the whole file is rejected.
_Avoid_: Validation error, invalid config

**Trusted repo file**:
A repo file whose exact content the user has approved for this repo; only a trusted repo file's actions and overrides take effect.
_Avoid_: Safe repo, allowed config

**Untrusted repo file**:
A repo file whose content the user has not yet approved (new, or changed since last approved); it has no effect until reviewed.
_Avoid_: Blocked file, pending file

**Ignored repo file**:
A repo file content the user has chosen not to trust; it stays without effect and is not offered for review again.

**Trust review**:
The screen where the user reads a repo file's commands, and what changed since the version they last trusted, then trusts or ignores it.
_Avoid_: Approval, consent

**Unreviewed action**:
An action whose latest config change came from an agent; its first run from the window always shows the resolved command for confirmation.
_Avoid_: Untrusted action (that is about repo files), agent action

**Run admission**:
The check that decides whether an action may start a run now, and why not: its repo file is not trusted, it is a disabled action, AI actions are off, it needs a confirmation, or it changed since the window showed it. The window and the MCP server ask the same check.
_Avoid_: Run checks, gate, permission

**Run log**:
The list of recent runs in the window, each with its command, outcome and output; it lives only until the app closes.
_Avoid_: Console, output panel, history (that is the commit list)

**Log file**:
The file the app writes its errors, panics and startup lines to, kept across launches and rotated by size; what a user sends when something breaks. Settings' About section opens its folder.
_Avoid_: Log (alone: say which), diagnostics file

**Update prompt**:
The dialog that offers a newer version from this repo's latest release, with its release notes, **Install and restart** and **Later**. The startup check shows it only for a newer version; **Check for updates** (command palette, Settings' About section) also reports "up to date" or the failure.
_Avoid_: Update popup, upgrade dialog

**Update signature**:
The minisign signature (`.sig`) of a release's installer, made with the updater's signing key (its public half is in `tauri.conf.json`); the app refuses an update whose installer doesn't match it.

**Sign-in hint**:
A plain line added to a failed run's toast and Run log entry when the failure is a known HTTPS or SSH sign-in problem, saying which one and what to do next.
_Avoid_: Auth error, credential prompt

**Refresh**:
Reloading the window's views from the repo after it changed, whether the change came from the app or from outside it; a _full refresh_ reloads every view at once.
_Avoid_: Reload, sync, poll

**History scope**:
Which commits the history list shows: a set of refs, always with HEAD, resolved from the branch tree. HEAD's branch, the main branch and pinned branches always show; every other ref follows its branch visibility rules, else its section's default (Local and Tags shown, Remotes hidden). The commit graph follows it, and lane 0 is always HEAD's first-parent chain.
_Avoid_: Filter, view, log range

**Branch visibility rule**:
A saved per-repo choice to show or hide refs in the history, set by an eye in the branch tree: a ref's own choice (its branch row), or a wildcard rule for a folder or section (such as `refs/heads/feature/*` or `refs/remotes/upstream/*`) that refs created later under it follow too. A ref's own choice wins over a folder or section rule, and the deepest rule wins over shallower ones. A rule for a ref that no longer exists is ignored.
_Avoid_: Filter, hidden flag

**Main branch**:
The branch every other branch is compared with, always shown in the history: the branch `origin/HEAD` points to (its local twin when one exists), else local `main`, else local `master`, else none.
_Avoid_: Default branch, trunk

**Collapsed merge**:
A merge in the history list that hides every commit only its second or later parents brought in, nested merges included; its dot is a ring with a dash. Merges start collapsed; expanding one shows its side chains under it, and collapsing it again hides everything inside.
_Avoid_: Folded merge (chips fold), hidden merge

**Side chain**:
What an expanded merge shows of one later parent: that parent's first-parent chain, down to where it meets the merge's own first-parent chain. A merge inside it stays collapsed until expanded on its own.
_Avoid_: Side branch (a branch is a ref), merged commits

**Pane**:
A self-contained part of the main window with its own divider: the branch tree, the history list, the commit details, the working-directory changes, or the commit box. The title bar, the toolbar and the banners are not panes.
_Avoid_: Panel, view, section

**Tab**:
One working tree open in the window, with its own selection, commit box text and run; several tabs can be open, one shown at a time. A working tree has at most one tab, so each linked worktree of a repo gets its own. An _empty tab_ holds no repo yet and shows the repo switcher, listing only repos without a tab.
_Avoid_: Project, workspace, window

**Tab group**:
A set of neighbouring tabs under one chip with an optional name and a color; collapsing it hides its tabs behind the chip. A tab is in at most one group, and a group left with no tabs disappears.
_Avoid_: Folder (the branch tree groups by folder), workspace, stack

**Title bar**:
The window's top strip, drawn by the client in place of the system's: the app icon, the Settings gear and the window buttons, with empty space that drags the window.
_Avoid_: Top bar, header

**Toolbar**:
The full-width row under the title bar holding the branch tree toggle, the actions placed in the toolbar and the command palette button; not a pane.
_Avoid_: Top bar, action bar, ribbon

**Branch tree**:
The pane listing the repo's pinned branches, local branches, remotes with their branches, tags, stashes and worktrees, grouped into folders by `/`. It is a column left of the history, or hidden; the toolbar's toggle button or Ctrl+B shows and hides it, per repo.
_Avoid_: Branch list, sidebar, refs pane

**Pinned branch**:
A branch the user has put in the branch tree's top section for quick access; kept per repo in app state, never in a config file.
_Avoid_: Favourite, starred branch, bookmark

**Zone**:
One of the two halves of the working-directory changes pane: _Unstaged_ or _Staged_. A file, hunk or line sits in exactly one zone and moves between them when staged or unstaged.
_Avoid_: Area, list, column

**Hunk**:
One block of nearby changed lines in a file's diff; the unit a change is staged, unstaged or discarded by, unless single lines are picked.
_Avoid_: Chunk, block

**Diff view**:
How the diffs show a file's changes: _unified_ (removed and added lines in one column) or _split_ (old file on the left, new file on the right). One global choice shared by the working-directory and commit details diffs; a pane too narrow for split shows unified until it widens.
_Avoid_: Diff layout (layout is a button's icon-and-label arrangement), diff mode

**Word highlight**:
The stronger tint on the words that changed between a removed line and the added line it is paired with, inside the lighter tint of the whole row.
_Avoid_: Intra-line diff, char highlight, word diff (git's word diff is a different, inline view)

**Discard**:
Throwing away an unstaged change (a file, hunk or lines) in the working directory; Git cannot bring it back.
_Avoid_: Revert (that adds a commit), reset

**Operation in progress**:
A merge, rebase, cherry-pick or revert that Git has stopped halfway, usually on a conflict, waiting to be continued, skipped or aborted.
_Avoid_: Pending operation, interrupted state, conflict state

**Operation banner**:
The strip under the toolbar that names the operation in progress, its step and its conflicted files, and offers Continue, Skip and Abort.
_Avoid_: Status bar, conflict banner

**Conflicted file**:
A file Git could not combine during an operation in progress, holding both sides between conflict markers until the user edits it and marks it resolved.
_Avoid_: Unmerged file, conflict (alone)
