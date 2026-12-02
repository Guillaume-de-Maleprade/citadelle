## Problem Statement

Citadelle opens one repo at a time in one window (v1 §1). A user who works across several repos has to switch back and forth with the repo switcher, losing each repo's selection, scroll and view on every switch, and cannot see at a glance which repos they are working in.

## Solution

Open several repos at once, each in its own **tab**, in a tab row under the title bar. Tabs can be put into **tab groups**, the way Chrome tab groups work: a chip with an optional name and a color that collapses its tabs out of sight.

This feature is scheduled **after the currently specified version 1**; it does not add a version 1 delivery criterion. Source: [#75](https://github.com/Guillaume-de-Maleprade/citadelle/issues/75).

## Decisions

### Tabs

- **A tab is one working tree.** A working tree has at most one tab; opening one that already has a tab focuses that tab. Each linked worktree of a repo gets its own tab, never the main worktree's ([#173](https://github.com/Guillaume-de-Maleprade/citadelle/issues/173)); there is no "open in this tab" for a worktree.
- **Worktree tabs:** the label stays the folder name; a linked worktree's tab has the tooltip `<path> · worktree of <repo>`. With **Group worktree tabs with their repo** on (`group_worktree_tabs`, default on, Settings ▸ Tabs), a new tab whose repo already has another tab open is grouped with it: when that tab is in a group (even a user-made group holding other repos), the new tab joins that group; otherwise a new group named after the repo, in the next unused color (wrapping once all are used), holds both, again after an ungroup. With no other tab of the repo open it stays ungrouped; with the setting off it goes standalone at the end of the row.
- **A tab's repo never changes.** There is no "switch this tab to another repo".
- **Empty tab:** a tab with no repo yet. It shows the repo switcher in its middle: the recent repos that have no tab (fuzzy filter) plus **Open folder…**. Picking one opens it in that tab. An empty tab cannot join a group.
- **Tab row:** a full-width row between the title bar and the toolbar, always shown while at least one tab exists, even a single one. Each tab shows the repo folder name and a ✕; a `+` after the last tab opens an empty tab. Tabs reorder by dragging, Chrome-style: the dragged tab follows the pointer and the other tabs slide aside to open the gap where it will land. When the tabs are wider than the window, the row scrolls sideways with the mouse wheel, and a ‹ and a › arrow at its ends (shown only then, each disabled at its end) scroll it a step.
- **Title bar:** the repo switcher leaves it. The title bar becomes: app icon, drag space, Settings gear, window buttons. The branch tree toggle lives at the left end of the toolbar (#135).
- **Closing:** Ctrl+W or ✕. A tab with a run going asks "<label> is running. Close and stop it?"; confirming kills the run's process tree and the Run log records it as *cancelled*. Closing drops the tab's commit box text. Closing the last tab leaves one empty tab; it never closes the window.

### Background tabs

- Only the shown tab is refreshed. A background tab keeps its watchers, but a watcher event only marks it as changed. Showing a tab always runs that quiet full refresh, so a changed tab is up to date at once. A changed background tab shows a small dot on its tab.
- Each tab keeps its own view in memory while hidden: the history read so far with its scope, selection and expanded merges, the commit details, both zones with their picked files and lines, the branch tree with its filter and open folders, the operation banner, and the commit box text. Showing the tab again puts it back at once, then one quiet full refresh reads whatever changed meanwhile, watched or not: no Loading state. The branch tree shown or hidden is window-wide unless `branch_tree_per_repo` is on (v1 §19.1).

### Runs

- **One run at a time per tab**, no longer per window. A run keeps going when its tab is in the background; the tab shows a spinner while it runs. The run indicator in the toolbar shows the shown tab's run.
- **One Run log** for the window; each entry is tagged with its tab's repo folder name.
- A background run's end marks its tab as changed, like a watcher event.

### Tab groups

- A tab is in at most one group. A group's tabs always sit next to each other, after its **chip**, which shows the name (optional; with no name, a colored dot) and the color.
- **Making:** a tab's context menu has **Add to new group**, **Add to group ▸ <name>** (just **Add to group** with the group's color dot when it has no name) and, in a group, **Remove from group** (the tab moves just after the group). Dragging a tab into a group's span adds it; dragging it out removes it. A group left with no tabs disappears. Dragging a group's chip moves the whole group as one block; it lands between tabs and groups, never inside another group. A click on the chip after a drag does not collapse it.
- **Color:** one of a fixed set of 8 theme tokens; a new group takes the next unused one.
- **Chip menu:** **Rename**, **Color**, **Ungroup** (keeps the tabs), **Close group** (closes all its tabs; asks first when one of them has a run going).
- **Collapsing:** clicking the chip collapses the group to its chip alone; clicking again expands it. Collapsing the group holding the shown tab moves focus to the nearest tab outside it; if there is none, an empty tab opens after the group. A collapsed chip shows a spinner while any of its tabs has a run going.
- No reserved keys for groups. **Collapse/expand group** and **Close group** are also UI commands in the command palette.

### Keys

| Key | Command |
|---|---|
| Ctrl+T | New empty tab |
| Ctrl+O | Repo switcher popup over the current tab (repos with no tab, plus **Open folder…**); the pick opens in a new tab |
| Ctrl+W | Close the current tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab in row order, skipping tabs in collapsed groups |
| Alt+1 … Alt+8 | Go to the tab at that position |
| Alt+9 | Go to the last tab |

All are reserved keys. Ctrl+1–4 keep focusing panes.

### Persistence

App state saves the open tabs and their order, the groups (name, color, collapsed or not, members) and the shown tab. Start restores them, replacing "reopen the most recent repo" (v1 §11). A tab whose folder is gone shows the Missing state.

## Changes to the v1 spec

Applied to `docs/spec/v1.md` with the implementation:

- §1: drop "One repo at a time, in one window … No tabs, no second window"; keep "no second window".
- §9.2: "one run at a time" becomes per tab; the run indicator shows the shown tab's run.
- §9.4: Run log entries carry the repo folder name.
- §5.1 app state: add tabs and groups.
- §11: start restores the tabs; switching repo becomes opening a tab.
- §12: the tab row in the layout sketch and the title bar without the repo switcher.
- §18.2: the repo switcher lives in the empty tab and the Ctrl+O popup.
- §22.1: add Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Alt+1–9; Ctrl+O changes meaning.
- §23: watchers per tab; background tabs only mark as changed.
