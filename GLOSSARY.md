# simple-git

A minimal desktop Git client where every button and context-menu entry is a user-defined action.

## Language

**Action**:
A user-defined command the client can run in the open repo, identified by a stable id and shown under a label in one or more places.
_Avoid_: Custom command, custom action, button

**Action id**:
The short, never-changing name that identifies an action across config files, the CLI and the MCP server.
_Avoid_: Action name, key

**Label**:
The text an action shows wherever it appears; free to change without affecting its identity.
_Avoid_: Title, name

**Place**:
A spot in the window where an action can appear: the toolbar, the command palette, or the context menu of a commit, the working directory, a file or a branch.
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
The state of an action that appears in a place but cannot run for the current selection, because a variable cannot be filled or too many items are selected.
_Avoid_: Disabled (that is a different thing)

**Multi action**:
An action that accepts several selected items at once, its plural variables expanding to all of them.
