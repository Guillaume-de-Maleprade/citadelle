# Branch tree (#54)

The branch tree replaces the temporary operation-only rail. Its 44 px rail
keeps the operation label and gold styling; the pinned pane keeps the gold
checkout lock line. Viewing history remains available during an operation.
`PaneFocus` owns Ctrl+1 and palette focus, with the tree disposing its handler
when destroyed. `CurrentSelection` receives branch names such as
`feature/x` or `origin/feature/x`, independently of the selected tip commit.

## Data and state

- `Repo::branch_tree` reads one `for-each-ref` batch and one NUL-separated
  `stash list` batch. `upstream:track` supplies ahead/behind on Git 2.40;
  symbolic remote HEAD refs are omitted. Annotated tags use their peeled
  commit. Tags pointing at non-commit objects are omitted from this commit UI.
- Branch history scopes carry fully qualified refs (`refs/heads/...` or
  `refs/remotes/...`), avoiding ambiguity with tags of the same name.
- Tag and stash selection keeps the current history scope. A loaded commit
  is selected in place; an unloaded commit opens details without paging
  unrelated history. The Viewing chip, history Escape and checkout return
  to HEAD. Late scope/detail reads cannot replace a newer selection.
- `state.json.branchTree` holds global pinned state and width in pixels
  (260 default, clamped to 180–600). Branch pins use full ref names and are
  keyed by the opened working-tree root. Saves are serialized and preserve
  other app-state keys and other repos' pins. This never edits config files.
- Local and current-branch ancestor folders start expanded; Pinned also
  starts expanded when present. Remotes, Tags and Stashes start collapsed.
  Search exposes matching leaves and their ancestors without changing the
  current expansion set. All branch groups put branches before folders.

## Writes and menus

Local checkout uses the existing switcher path. Remote checkout switches the
local branch if present, otherwise creates it with tracking. Tag checkout
detaches HEAD. Checkout checks operation markers in Rust as well as the
window's run/operation guard. All tree writes use the app write queue and
refresh suspension; failures use the existing sticky toast and Run log.

Remote menus omit the four local-only built-in action ids, including their
overrides, while retaining user branch actions. Tag menus use the commit
place plus Delete tag. Stashes expose only Apply, Pop and Drop; Drop uses
the existing two-click, three-second confirmation behavior. Context menus
hold refreshes and copy their selection before loading actions.

## Validation and smoke handoff

Rust integration tests use real temporary repos for snapshots, tracking,
history scopes, checkout, tag deletion and stash writes. Angular logic tests
cover grouping, initial expansion, timers, persistence, selection races,
refresh, menus and keyboard navigation behind mocked Tauri commands.

The parent performs the combined real WebView2 smoke, including Ctrl+1,
hover-open and pinned screenshots, divider persistence, operation gold/lock,
remote tracking checkout, tag/stash details and action menus. No screenshots
were captured in this implementation checkout.
