---
status: accepted
---

# Settings in its own window

Every other dialog in Citadelle is a modal over the main window. Settings instead opens in a separate window, owned by the main window, so the user sees theme, history, diff and snippet changes take effect in the main window as they make them, with no backdrop covering it (issue #112). The cost is a second webview, and state kept in sync between the two windows: the config already reloads through the file watcher, but app-state values such as the Diff view and snippet suspension need events.

Accepted after both versions were tried in the real app (#144): the window was kept and the modal deleted, along with the switch that chose between them.

## Considered Options

- **A wider modal with a section list.** Simpler, one webview, no syncing. Built and tried (#142), then deleted: the backdrop hides the main window while changes are made.
- **A modal without a backdrop.** Rejected: it still sits on top of the panes it changes and cannot be moved aside.
