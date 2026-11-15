# A separate console binary for the CLI and the MCP server

The client ships as two executables built from one Cargo workspace: the Tauri desktop app, and one small console binary that is both the CLI and the stdio MCP server (an `mcp` subcommand). A shared core crate owns the config model, validation and the save procedure. The two never talk to each other: the console binary edits the config files, and the running app notices through its file watcher. We chose this over one binary with modes, because a release Tauri binary is a Windows GUI-subsystem program (no terminal output, the shell does not wait, Ctrl+C does not reach it) and the console workarounds are fragile. We also chose it over an MCP server hosted inside the app over localhost HTTP, because that one does nothing while the app is closed and gives no CLI.

## Consequences

- Every config edit (add, list, update, remove, export, import actions; list variables and places) works with the app closed or running.
- Every writer (UI form, CLI, MCP server) saves the same way: lock file, temp file in the same folder, rename. The app reloads only through its watcher, its own saves included.
- The app watches the user file's folder and the open repo's root, debounced and filtered by file name.
- `<cli> [path]` starts the app on that repo, or switches the running app's one window to it through single-instance forwarding: a path, never app state.
- The console binary cannot read the live selection or run an action. If agents need that, the app adds a localhost endpoint for those tools only, on top of this shape.
- Settings offers an "Add to PATH / Remove from PATH" toggle that edits the user PATH, so no installer is needed for agents or the terminal to find the CLI.
