# Actions list and Settings (#57)

Based on `stage/1-the-client` at `9e52a77` (#53/#55/#56).

`SettingsDialog` renders `UiCommandHooks.dialog()` (`actions` or `settings`)
and closes through `closeDialog()`, including native dialog cancellation.
The host uses `showModal()` for focus ownership. `SettingsDialogStore` holds
repo refreshes until it closes; config reloads still update its rows and settings.
The existing keyboard dispatcher suppresses action shortcuts while it is open.

## Effective actions and provenance

- One row per effective action, grouped by its defining layer (Built-in, User
  file, Repo file), retaining place order inside each group. Applied overrides
  get a mark rather than a duplicate row or a different group.
- Defaults for omitted optional fields belong to the defining layer. An applied
  override updates only the sources of fields it actually supplies. The `id`
  source stays with its definition. Shortcut warnings retain the field's source
  even when its effective shortcut is ignored.
- Untrusted/ignored repo overrides have no effect on values, field sources or
  the file button. New untrusted repo actions remain visible and inspectable.
- Last-good values retain their last-good sources and entry lines when a file
  breaks; the dialog also shows the current file error.
- `action_detail` resolves every effective action with the current selection and
  default input values, including disabled, AI-off, untrusted and no-place
  actions. It is a separate read-only transport and cannot launch a run. Run
  lookup and its enabled/AI/trust/shortcut checks remain in force.
- Open file targets the latest **applied** entry's `[[action]]` header. Built-in
  only actions have no file button. The Settings button targets the user file.

## Saves and external files

Explicit theme choices and the AI switch use `ConfigStore.setTheme` and
`setAiActions`; top-bar/palette toggles call the same methods. Settings are
applied only from the existing config watcher, after the shared atomic save.
The save procedure validates the freshly read file before editing as well as
after editing, so even a write that would repair a broken setting is refused.

`open_config_file` uses `code --goto <file>:<line>` when found on PATH, including
the Windows sh and cmd launchers; otherwise it asks the default app to open the
file without a line. Every launcher uses `citadelle_git::process::command` and
`Process::spawn`. The app retains its Job Object until shutdown, allowing an
editor to outlive its launcher without escaping the shared process lifetime.

## Parent smoke check

The parent owns the combined real WebView2 smoke. No screenshots were captured
in this checkout. Check Ctrl+, and both palette dialog commands; disabled,
no-place and AI-off rows; label/description filtering; sources after partial
overrides; shortcut warnings naming the holder; untrusted rows and ignored
overrides; file opening at the entry line and default-app fallback; theme and
AI reloads; broken-user-file refusal; Escape/focus return; held repo refreshes.
Any captured screenshots belong under the root repo's `target/stage1-smoke`.
