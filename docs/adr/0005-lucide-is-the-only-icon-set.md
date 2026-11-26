# Lucide is the client's only icon set

The client drew its own 42 duotone icons with short Git names (`fetch`, `stage`, `cherry-pick`) and offered Lucide as an extra pack behind a `lucide:` prefix. We replaced the hand-drawn set with Lucide, single-tone at its native 2 px stroke, and dropped the prefix: a bare `icon =` name is a Lucide name or one of Lucide's aliases. One well-known set of about 2,100 icons, with names users and agents already know, beats a small hand-drawn set that needed a second namespace for everything else. We gave up the duotone accent and a few Git-specific drawings (rebase, cherry-pick, checkout and reset have no exact Lucide twin), and every config's icon names changed.

The pack machinery from ADR 0004 stays: Lucide is still vendored at a pinned version, its aliases are still accepted, and a typo is still a config error. Only the `pack:` prefix and the second namespace are gone.

## Considered Options

- **Keep the 42 short names, each drawn by a Lucide icon, with `lucide:` for the rest.** Rejected: two namespaces for one set of drawings, and the short names hide which icon the user gets.
- **Lucide names plus the 42 short names as extra aliases.** Rejected: no users yet, so there is nothing to stay compatible with.
- **Lucide at the client's 1.6 px stroke, or with a soft accent fill standing in for duotone.** Rejected after the prototype on branch `prototype/lucide-default-icons` (issue #91): 2 px reads best, and the fill turns muddy on open paths.

## Consequences

- The window's own icons (title bar, toolbar, diff controls, about 40) are compiled into the startup bundle; the full set still loads as its own chunk, preloaded just after the first frame, and an action icon shows the play triangle until it arrives.
- Revert, Undo, Reset and Discard were all backward arrows; they now differ: `undo-2`, `undo`, `step-back` and `eraser`.
