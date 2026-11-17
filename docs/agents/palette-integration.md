# Palette and keyboard integration (#53)

Initial base: `stage/1-the-client` at `2be29b975258c9bf7f7063f022874d992559aa8e` (#51).
Merged integration `db2ee6a` including #55/#56 before final checks.

## Branch tree (#54)

Inject `PaneFocus` and register `register('branches', () => { /* open the rail and focus its tree */ })`.
Dispose the returned function on destruction. Ctrl+1 and the palette's Focus branch tree use this same command.
The shell falls back to `app-branch-tree` / `[data-pane="branches"]`, then the existing branch switcher, until the tree registers.

Publish selections through `CurrentSelection.set({kind:'branch', branch: fullName}, 'branches')`.
History, details and zones already publish theirs. The toolbar and shortcuts use the latest selection;
the palette copies it once on opening. Optional source names allow refreshes to reconcile only their own selection.

## Operation UI (#56)

Inject the dependency-free `UiCommandHooks`, not `UiCommands`, into operation state.
The merged #56 `OperationStore` is already connected: Continue/Abort/Skip use its run and two-click confirmation flow.
To contribute or replace commands, set `operationCommands` to live `UiCommand[]` descriptors: stable `id`, operation-specific `label`
(`Continue rebase`, `Abort merge`, `Skip cherry-pick`), `description`, `shortcut`, `greyed`, and `run`.
Use `[]` for no extra contributions. An identical id replaces a native operation command.
The palette ranks, greys and invokes these alongside other UI commands.
Callbacks own the existing run/confirmation flow; do not model these as config actions.
The hook service deliberately has no commit-box/zones dependencies, to avoid injection cycles.

Nested branch picking calls `BranchSwitcherStore.checkout` and reads its `checkoutBlocked` state,
so operation blocking also protects the palette. The nested picker shows its gold `lockReason` line.

## Actions list and settings (#57)

Inject `UiCommandHooks` in the dialog host and render `dialog()`:
`'actions'` from Ctrl+, or Open actions list; `'settings'` from Open settings.
Close with `closeDialog()`; the global Escape dispatcher does this too. While a dialog is open,
global action shortcuts and other reserved commands are suppressed (Refresh and Escape remain available).
The commands are present and publish requests now; #57 supplies the actual dialog rendering.

`ConfigStore.aiActions`, `toggleAiActions`, and `warnings` are exposed. `Commands.setAiActions`
uses Rust's atomic settings save and the existing config reload path. Theme behavior is unchanged.
`Action.shortcutWarning` holds the malformed/clashing shortcut warning for each row;
`ConfigView.warnings` also contains them. A clashing warning names the holder and the effective
`shortcut` is null, so it is neither shown nor dispatched by the palette.

## Shortcut launch transport

`LaunchPlace = Place | null`. `null` means an action shortcut and includes actions without places;
it is not a new config place. `placeActions`, `resolveCommand` and `startRun` accept it.
The backend still enforces enabled/AI filtering and effective shortcut ownership.
Inputs and confirmations always go through `ActionStarter`.

## Spec interpretations and smoke work

- A shortcut's precedence comes from the file entry that last sets the shortcut field;
  changing only an action's label does not promote an inherited shortcut to that layer.
- Disabled actions and AI actions while off do not claim keys. Reserved keys always win
  among eligible actions. Modifiers compare exactly; digits use `DigitN`, punctuation uses the typed character.
  Literal plus is written `ctrl++` (or with additional modifiers).
- Untrusted/ignored repo actions do not claim keys, and ignored overrides do not promote shortcut precedence.
  The trust review retains modal keyboard ownership and Escape closes it.
- Runnable entries stay before greyed entries even when a greyed entry is recent or a better label match.
- The header shows up to three names, then `+N more`; §21's three-file example shows only two names,
  while its prose allows three. The implementation follows the prose limit.
- With no line selection, Shift+Down/Up starts at the first changed line of the focused hunk;
  subsequent presses extend/shrink within the same file. Hunk navigation clamps at the ends.
- UI command requests count as recent when invoked; actions count only once the runner accepts them,
  including after inputs/confirmation. Cancelling an input dialog creates no recent entry.

The parent performs the combined real WebView2 smoke and screenshot posting after #54/#56/#57 integration.
Exercise the palette button/Ctrl+P, label/description filtering, recents, frozen selection, greyed rows,
nested branch/repo picking and Backspace, action inputs, AZERTY Ctrl+1–4, clashes/warnings, Changes keys,
dialog requests and operation commands. No screenshots were captured in this implementation checkout.
