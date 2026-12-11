# CSS customization surface

The names a [CSS snippet](../GLOSSARY.md) can rely on, following [ADR 0003](adr/0003-explicit-css-customization-surface.md). Snippets live in `%APPDATA%\Citadelle\snippets`, are enabled in Settings and apply after every built-in style ([spec](spec/user-css.md)).

## Finding names while writing a snippet

- **Supported names** in Settings, under the snippet list, lists every variable with its current value, every part and every state below. Click a name to copy what a snippet writes for it (`var(--accent)`, `[data-ui~="history"]`, `[data-ui-selected]`). The list comes from `app/src/app/snippets/css-surface.ts`; keep it and this page in step.
- **Inspect interface** (Settings, or the palette) opens the WebView2 developer tools, in release builds too. Pick an element to see its `data-ui` part, its states and the rules that style it, including your snippets' `<style data-snippet="…">` elements at the end of `<head>`. F12 and Ctrl+Shift+I open them as well.

## What is guaranteed

- **Supported:** the appearance variables, the `data-ui` parts and the `data-ui-*` states listed below, plus `:root[data-theme]` for the dark/light mode. A supported name keeps its meaning across releases.
- **Renames keep aliases.** A renamed variable keeps its former name working (the built-in styles read the new one through the old one). A renamed part keeps its former name as an extra `data-ui` token, which is why parts are matched with `~=`: write `[data-ui~="history"]`, not `[data-ui="history"]`.
- **Everything else is usable but unsupported.** Other classes, elements, attributes and the nesting between parts can change in any release. Select them if you need to; expect to fix such rules after an update.
- **Not frozen:** the DOM structure as a whole, the order and nesting of parts, and the layout dimensions the app computes itself (divider shares, the branch tree width, inline sizes set while dragging). A snippet can override them, but the app doesn't promise to keep them overridable in the same way.
- **Theme choice stays the app's.** Snippets style each mode through `:root[data-theme='dark']` and `:root[data-theme='light']`; they never change which mode is saved. CSS can hide or move a control but doesn't change what an action does.
- **Resources:** `@import`, `url(...)`, `image-set(...)` and similar resource loads are ignored in this first delivery (the rest of the snippet still applies). Installed fonts are available by family name.

## When a snippet breaks the window

- **Suspend all snippets** in Settings removes every snippet's styling and stays saved across restarts; each snippet keeps its own choice and the order, and resuming brings them back.
- **Start with `--no-snippets`** when a snippet hides the controls you'd need: that session applies no snippet and the launch itself saves nothing. Changes you make in Settings during that session (toggling, reordering, resetting the order, suspending) are saved as usual, so suspending all snippets there is the way to keep them off for the next ordinary launch.
- `--no-snippets` counts only for the launch that starts Citadelle. A second launch while Citadelle already runs hands its repo path to the running window and ignores the option: quit Citadelle first.

The release smoke for snippets is in [snippets-integration.md](agents/snippets-integration.md).

## Appearance variables

Set on `:root`. Shared by both modes:

| Variable | Use |
| --- | --- |
| `--font` | UI text font family |
| `--head` | heading font family |
| `--mono` | code, SHAs, diffs, logs |
| `--diff-ligatures` | `font-variant-ligatures` for diff code; `none` turns ligatures off |
| `--radius` | controls and hunks |
| `--radius-lg` | panes, banners, dialogs |
| `--gap` | space between boxes: panes, zones, file diffs, a card's edge |
| `--row` | history row height (two lines) |
| `--backdrop` | behind a modal dialog |

Set per mode (`:root[data-theme='dark']`, `:root[data-theme='light']`):

| Variable | Use |
| --- | --- |
| `--bg` | window background |
| `--panel`, `--panel2` | pane background, raised or hovered surfaces |
| `--line` | borders and separators |
| `--text`, `--muted` | body text, secondary text |
| `--accent`, `--on-accent`, `--accent-soft` | accent colour, text on it, its soft tint (selection) |
| `--accent2` | second accent (HEAD chip, markers) |
| `--warn`, `--warn-soft` | warnings, operation banner, conflicts |
| `--tag-bg`, `--tag-text` | tag chip background, tag chip text and outline |
| `--add`, `--add-text` | added lines background and text |
| `--del`, `--del-text` | removed lines background and text, errors |
| `--add-word`, `--del-word` | word highlights: changed words inside added and removed lines (background only) |
| `--sel` | picked diff lines |
| `--shadow`, `--shadow-card` | floating overlays, cards |
| `--scroll-thumb`, `--scroll-thumb-hover` | scrollbar thumb, and on hover or drag |
| `--lane-0` | commit graph lane 0: HEAD's first-parent chain (the accent by default) |
| `--lane-1` … `--lane-7` | the other commit graph lanes, in the order they open |

Snippets load after the built-in styles and the per-mode built-in values sit under `:where()` (no specificity), so a snippet's plain `:root { … }` overrides them in both modes, and `:root[data-theme='light'] { … }` or `:root[data-theme='dark'] { … }` overrides one mode, winning over the snippet's own `:root` rule.

## Parts

Match with `[data-ui~="<name>"]`.

| Part | What |
| --- | --- |
| `title-bar` | the title bar: branch tree toggle, icon, theme button, window buttons |
| `tab-row` | the tab row under the title bar: the tabs, the group chips and `+` |
| `tab` | one tab: its repo folder name and ✕ |
| `tab-group` | a tab group's chip: its name, or a colored dot without one |
| `repo-switcher` | the repo switcher: in an empty tab and the Ctrl+O popup |
| `toolbar` | the toolbar row under the tab row: the actions, the run indicator and the palette button |
| `toolbar-more` | the toolbar's `⋯` button holding the actions that don't fit |
| `action` | an action button: toolbar, commit details, commit box, context menu |
| `operation-banner` | the merge/rebase/… banner under the toolbar |
| `trust-banner` | the "repo file not trusted" banner |
| `workspace` | the area under the banners holding the panes |
| `branch-tree-toggle` | the toolbar button that shows and hides the branch tree |
| `branch-tree` | the branch tree pane, with its divider; absent from layout while hidden |
| `branch-panel` | the tree panel with its filter and rows |
| `branch-row` | one row: section, folder, branch, tag or stash |
| `history` | the history pane |
| `history-row` | one row, the Working directory row first |
| `file-count` | a commit row's count of changed files, on its first line |
| `ref-chip` | a branch or tag chip, on a commit row or in commit details |
| `chip-pill` | the `⑂ +N` pill holding the chips a narrow row folded |
| `history-scope` | the bar at the top of the history: the "Viewing" chip and the All branches toggle |
| `history-graph` | a history row's slice of the commit graph, the working-directory row's square included |
| `graph-dot` | a commit's dot in the graph: filled, or a ring for a merge; clicking a merge's dot expands or collapses it |
| `divider` | a draggable divider between panes or zones |
| `commit-details` | the commit details pane |
| `changes` | the working-directory changes pane |
| `zone` | one zone; `[data-zone="unstaged"]` or `[data-zone="staged"]` tells which |
| `stats-chip` | the size of a file list: the file-count chip and `+N −N`, in a zone header and the commit details files bar |
| `file-diff` | one file's diff card, in a zone or in commit details |
| `commit-box` | the commit box |
| `commit-button` | the Commit button |
| `context-menu`, `menu-item` | a context menu and its entries |
| `command-palette`, `palette-entry` | the command palette and its entries |
| `action-dialog` | an action's inputs or confirm dialog |
| `actions-list` | the actions list dialog |
| `action-editor` | the action editor (stage 2) |
| `remove-action-dialog` | the Remove action confirm |
| `trust-review` | the repo file review dialog |
| `run-log` | the Run log drawer |
| `toasts`, `toast` | the notification stack and one notification |
| `tooltip` | an action tooltip |

## States

Boolean attributes on a part; match with `[data-ui-<state>]`.

| State | On | Meaning |
| --- | --- | --- |
| `data-ui-selected` | `history-row`, `branch-row`, `file-diff`, `palette-entry`, `tab` | selected (the active entry in the palette, the shown tab) |
| `data-ui-current` | `branch-row`, `ref-chip` | the checked-out branch |
| `data-ui-greyed` | `action`, `commit-button`, `menu-item`, `palette-entry` | greyed out: can't run now (the tooltip says why) |
| `data-ui-conflicted` | `file-diff` | a file with an unresolved conflict |
| `data-ui-collapsed` | `graph-dot`, `tab-group`, `zone` | a collapsed merge, drawn as a ring with a dash; a collapsed tab group; a collapsed zone, showing its header only |
| `data-ui-running` | `action` in the commit box, `tab` | its run is in progress |
| `data-ui-changed` | `tab` | a background tab whose repo changed since it last showed |

## Examples

Each one is a complete snippet file.

Colours for both modes, then one mode only:

```css
:root {
  --accent: #4cc2ff;
  --radius: 2px;
}

:root[data-theme='light'] {
  --bg: #f6f6f6;
  --panel: #ffffff;
}

:root[data-theme='dark'] {
  --bg: #0b0b0c;
  --panel: #161618;
}
```

Typography and density with installed fonts:

```css
:root {
  --font: 'IBM Plex Sans', sans-serif;
  --mono: 'JetBrains Mono', monospace;
  --diff-ligatures: none;
  --row: 26px;
  --gap: 3px;
}
```

A major part: hide the branch tree, and give the title bar a coloured edge:

```css
[data-ui~="branch-tree"] {
  display: none;
}

[data-ui~="title-bar"] {
  border-bottom: 2px solid var(--accent);
}
```

Useful states:

```css
[data-ui~="history-row"][data-ui-selected] {
  font-weight: 600;
}

[data-ui~="branch-row"][data-ui-current] {
  color: var(--accent2);
}

[data-ui~="action"][data-ui-greyed] {
  opacity: 0.25;
}

[data-ui~="file-diff"][data-ui-conflicted] {
  outline: 2px solid var(--warn);
}
```

## Stage 2 review

Stage 2 (#38) added the action editor, the actions list's *unreviewed* mark, the config change history and the trust review of the app's own writes. The inventory covers the dialogs holding them: `action-editor` (its History tab included), `actions-list`, `trust-review`, plus `action-dialog` for the confirm shown before an unreviewed action runs. The fields and tags inside these dialogs stay unsupported: they are dense forms likely to change.
