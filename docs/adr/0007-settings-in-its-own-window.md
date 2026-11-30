---
status: proposed
---

# Settings in its own window

Every other dialog in Citadelle is a modal over the main window. Settings instead opens in a separate window, owned by the main window, so the user sees theme, history, diff and snippet changes take effect in the main window as they make them, with no backdrop covering it (issue #112). The cost is a second webview, and state kept in sync between the two windows: the config already reloads through the file watcher, but app-state values such as the Diff view and snippet suspension need events.

Status stays proposed until both the modal and the window versions have been tried in the real app; the one not kept is deleted.

## Considered Options

- **A wider modal with a section list.** Simpler, one webview, no syncing. Kept as the fallback: the backdrop hides the main window while changes are made.
- **A modal without a backdrop.** Rejected: it still sits on top of the panes it changes and cannot be moved aside.
