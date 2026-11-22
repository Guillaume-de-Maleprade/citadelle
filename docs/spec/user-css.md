## Problem Statement

Citadelle offers its built-in Crest appearance in dark and light modes. A user cannot persist personal CSS changes to colors, typography, density, spacing or layout, or manage independent customizations without modifying the application. Existing CSS variables and component selectors have no documented compatibility contract for this use.

Users need an appearance they control across all their repos, with immediate feedback while editing and a reliable recovery path if their CSS makes the window difficult to use.

## Solution

Add personal **CSS snippets**: separate CSS files discovered in a snippets subfolder of the existing personal configuration directory. Settings lists the snippets, lets the user enable each one, reorder them by drag and drop, open their folder and check enabled snippets for problems. Saved CSS changes apply live.

Snippets can customize appearance and layout broadly, including hiding elements. They apply after built-in styles and can provide common or mode-specific overrides while preserving the existing dark/light choice. Documented appearance variables and dedicated selectors provide a stable customization surface.

The initial delivery uses self-contained snippets and installed fonts. Imports and resource-loading constructs are ignored without discarding unrelated CSS. Resource support is a planned later feature. Persistent global suspension and a session-only startup bypass provide recovery without losing individual activation choices.

This feature is scheduled **after the currently specified version 1**; it does not add a version 1 delivery criterion.

## User Stories

1. As a Citadelle user, I want to change colors, so that the window matches my visual preferences.
2. As a Citadelle user, I want to choose installed fonts, so that text is comfortable to read.
3. As a Citadelle user, I want to adjust density, spacing and dimensions, so that the window suits my screen and workflow.
4. As a Citadelle user, I want to change layout and hide elements through CSS, so that I can tailor the interface beyond fixed theme options.
5. As a Citadelle user, I want my snippets to apply across all repos, so that switching repos preserves my personal appearance.
6. As a Citadelle user, I want a repo to be unable to impose its own stylesheet, so that opening it does not replace my appearance choices.
7. As a Citadelle user, I want separate CSS snippets, so that I can manage unrelated changes independently.
8. As a Citadelle user, I want Settings to open the snippets folder, so that I can create and edit files in my chosen editor.
9. As a Citadelle user, I want top-level CSS files to appear automatically in Settings, so that adding a snippet needs no restart or discovery command.
10. As a Citadelle user, I want new snippets to start disabled, so that adding a file does not immediately change the window.
11. As a Citadelle user, I want to enable or disable each snippet separately, so that I can compare and combine customizations.
12. As a Citadelle user, I want activation choices to survive restart, so that I do not have to recreate my setup.
13. As a Citadelle user, I want activation choices to follow filenames, so that each snippet has a predictable identity.
14. As a Citadelle user, I want a renamed snippet to appear as a new disabled entry, so that a new name does not silently inherit another entry's activation.
15. As a Citadelle user, I want a missing snippet to stop applying while its activation choice is remembered, so that restoring the same file preserves my preference.
16. As a Citadelle user, I want saved edits to an enabled snippet to apply immediately, so that I can iterate without restarting Citadelle.
17. As a Citadelle user, I want disabling or deleting a snippet to remove its styling, so that the window reflects the available and enabled files.
18. As a Citadelle user, I want alphabetical ordering by default, so that filenames provide a predictable initial order.
19. As a Citadelle user, I want to reorder snippets by drag and drop, so that I can control precedence without renaming files.
20. As a Citadelle user, I want manual order to survive restart, so that my chosen precedence remains stable.
21. As a Citadelle user, I want newly discovered snippets appended disabled in manual mode, so that discovery does not rearrange my existing customizations.
22. As a Citadelle user, I want to reset ordering to alphabetical, so that I can return to filename-based organization.
23. As a Citadelle user, I want snippets applied after built-in styles, so that ordinary CSS overrides can customize the shipped appearance.
24. As a Citadelle user, I want shared and dark/light-specific rules, so that my customizations work with the existing theme choice.
25. As a Citadelle user, I want documented appearance variables and selectors, so that supported customizations survive application changes.
26. As a Citadelle user, I want old supported names retained as aliases when renamed, so that a naming change does not break my snippets.
27. As a Citadelle user, I want supported selectors for useful states such as selected, greyed-out and conflicted, so that those states remain distinguishable.
28. As a Citadelle user, I want to use other DOM selectors when necessary, so that deeper customization remains possible with an understood compatibility limit.
29. As a Citadelle user, I want to check all enabled snippets from their Settings list, so that I can find file and syntax problems in one place.
30. As a Citadelle user, I want per-file diagnostics with line and column positions when available, so that I can locate problems in my editor.
31. As a Citadelle user, I want usable CSS to continue applying despite ordinary syntax mistakes, so that one bad declaration does not discard all customization.
32. As a Citadelle user, I want an unreadable file to retain its last loaded version and report the error, so that a read failure does not unnecessarily disrupt the window.
33. As a Citadelle user, I want other snippets to keep working when one fails, so that a local problem remains local.
34. As a Citadelle user, I want unsupported imports and resource references ignored and reported, so that the rest of a snippet remains useful within the first delivery's limits.
35. As a Citadelle user, I want to suspend all snippets without changing individual choices, so that I can quickly return to the built-in appearance.
36. As a Citadelle user, I want suspension to survive restart, so that recovery is not undone at the next launch.
37. As a Citadelle user, I want a startup option that bypasses user CSS for one session, so that I can recover even when CSS hides the normal controls.
38. As a Citadelle user, I want startup bypass to preserve saved choices, so that a recovery launch does not overwrite my preferences.
39. As a Citadelle user, I want the supported customization inventory completed for stage 2 interfaces, so that new interface elements are covered by the documentation.

## Implementation Decisions

- **Scope and ownership:** extend the desktop application after version 1. Appearance remains personal and global across repos. Repo files neither supply snippets nor select appearance. Personal per-repo rules are deferred.
- **Terminology and compatibility:** use CSS snippet as defined in the domain glossary and follow ADR 0003's compatibility boundary. A snippet is a stylesheet, not an action or the user file.
- **Discovery:** discover CSS files directly inside the fixed snippets subfolder of the existing personal configuration directory. Do not recursively expose subdirectories as selectable snippets. Settings includes Open snippets folder; creation and editing happen externally.
- **Lifecycle and identity:** new filenames start disabled. Persist activation choices by filename. Renaming creates a new disabled identity. Missing files do not apply; retain their activation preference for a later return under the same name. Detect folder and file changes automatically.
- **Ordering:** use alphabetical filename order initially. Drag and drop switches to a persistent manual order and changes application order immediately. Newly discovered files append disabled in manual mode. Reset restores alphabetical ordering. Reordering does not implicitly enable a snippet.
- **Cascade:** install enabled snippets after application styles and in current list order. Ordinary CSS cascade rules still apply: order resolves ties at the applicable cascade priority, rather than overriding specificity or importance by itself. Remove styling when a snippet is disabled or deleted, globally suspended or bypassed at startup.
- **Theme integration:** retain the dark/light setting and root mode state. Snippets can express common overrides and variants for each mode; CSS does not change the application's saved mode. Shipped Crest values remain defaults beneath user customization.
- **Stable surface:** document the existing appearance variables and dedicated selectors for major UI parts and useful states, including selected, greyed-out and conflicted. Other DOM selectors are usable without a compatibility guarantee. Retain old supported names as aliases when renaming. Publish the precise inventory with implementation and review and extend it after stage 2 is complete. This does not freeze the entire DOM or make every layout dimension user-owned.
- **Existing modules:** extend configuration/settings orchestration, the filesystem watcher, the typed Tauri command/event layer and corresponding mock, Settings UI, theme/style application and startup handling. Reuse established persistence and save conventions rather than introducing an independent settings system or communication channel.
- **Command/event contract:** expose the discovered list, activation choices, effective ordering, suspension/bypass status and relevant errors. Support toggling, reordering, resetting order, opening the folder, checking enabled snippets and suspending/resuming customization. Frontend updates follow the existing event-driven configuration model. Exact transport names and persistence keys remain implementation choices.
- **Live reload:** watch the snippets folder using the existing debounced watcher pattern, including ordinary editor save/replace behavior. Apply saved changes to enabled top-level files without restart. Discovery and style updates remain independent of Git repo refreshes.
- **Read failures:** retain the last successfully loaded version for the running session if a file becomes unreadable, and surface a file-specific error. A newly unreadable file without a previous version contributes no styling. Deletion removes styling rather than preserving stale CSS. Unrelated snippets continue working. Disabled, suspended or bypassed snippets never remain applied through this fallback.
- **Forgiving syntax:** ordinary syntax mistakes do not become a whole-file rejection policy. Preserve browser-style application of usable CSS. Syntax diagnostics are informative rather than an instruction to discard all styling.
- **Check enabled snippets:** add a button in the snippet list. Use an existing CSS parser to inspect readability and syntax of enabled top-level files. Present per-file diagnostics with line/column positions when available. Do not build a custom CSS linter. The check does not validate imported dependencies, guarantee visual correctness or modify activation choices and ordering.
- **Initial resource policy:** ignore imports and resource-loading declarations, including local and remote images, font files and embedded data resources. Continue applying the rest of the CSS. Installed font families remain available. Check enabled snippets reports ignored constructs as well as syntax and read problems.
- **Always enforce resource prevention:** apply the policy on initial load and every update, independently of whether the check is run. Disallowed resources must not be fetched. The mechanism is an implementation choice, but must account for CSS resource-loading constructs rather than relying on optional validation or naive string replacement.
- **Persistent suspension:** provide a global control/command that removes all snippet styling and persists across restarts, preserving individual choices and ordering. Resuming reapplies currently available enabled snippets in remembered order.
- **Startup bypass:** provide a startup option that prevents user CSS from applying for that session without changing persisted activation, ordering or suspension preferences. It must take effect before snippets can make the window unusable and be respected by startup argument handling. The option name remains an implementation choice.
- **Future resources:** record imports, images and font-file loading as a planned later feature. Design local/remote loading, caching and dependency reload promises with that extension; do not enable resource serving in this initial delivery.

## Testing Decisions

- **Validated scope:** the user approved reusing configuration API and watcher integration tests with real temporary directories, Angular tests behind simulated Tauri commands, and the existing WebView2 smoke check for actual CSS behavior. Prefer existing seams over a new end-to-end framework.
- **Good tests:** assert external behavior: discovered entries, effective activation and ordering, emitted state, persistence after recreation/restart, diagnostics, visible styling and absence of resource loads. Avoid private helper calls, internal DOM insertion strategies and parser internals.
- **Primary automated seam:** exercise desktop configuration/snippet orchestration through public command/event behavior with real temporary folders and the established mock Tauri application pattern. Cover new files disabled, toggles, alphabetical/manual ordering, reset, new-file placement, edit/replace saves, rename, deletion/reappearance, read-error fallback, recovery, restart persistence, suspension and bypass. Wait for observable changes with bounded deadlines rather than fixed sleeps or exact filesystem event counts.
- **Angular integration:** extend the typed command mock and Settings/configuration tests to cover the list and errors, toggles, drag-and-drop results, reset, suspension, checking and event-driven updates. Follow existing logic-focused tests instead of layout snapshots. Theme tests cover preservation of the document's dark/light mode.
- **Real WebView2 smoke:** extend the existing desktop smoke procedure with snippets changing colors, typography/density and a layout or visibility rule. Verify actual cascade results, alphabetical and dragged order, saved edits, dark/light variants, toggling/deletion, suspension/resume and a bypassed launch followed by an ordinary launch with saved choices intact. Capture Settings and diagnostic states in normal UI evidence. The checklist is in [snippets-integration.md](../agents/snippets-integration.md).
- **Resource and syntax behavior:** in the actual WebView, exercise imports, local/HTTPS references, embedded data resources and indirect resource-loading constructs alongside valid appearance rules. Verify no disallowed resource loads on initial load or live update, usable CSS continues applying, and the check reports ignored constructs. Verify ordinary invalid syntax yields useful diagnostics without rejecting unrelated usable CSS or other snippets. Add a focused parser/policy regression test only when the existing higher-level seam cannot reproduce a needed case.
- **Prior art:** configuration integration tests already use temporary files, a mock Tauri application, watcher events, bounded waits and restart checks. Angular ConfigStore and SettingsDialogStore tests use MockCommands for saves and reloads; ThemeStore tests inspect document mode. Follow the existing WebView2 smoke-with-screenshots procedure instead of adding a WebDriver suite.
- **Completion:** run required repository checks during implementation. Publish the supported variable/selector inventory and exercise representative overrides; review and extend that inventory after stage 2. Implementation tests are not run merely to publish this specification.

## Out of Scope

- Adding the feature to current version 1 release criteria.
- Repo-supplied CSS and personal rules for particular repos in the initial delivery.
- CSS imports or loading local/remote images and font files, including embedded data resources, in the initial delivery. Resource support is planned for a later version.
- Watching imported dependencies, resource-tree cache invalidation, remote polling, download management or detailed dependency diagnostics.
- An integrated CSS editor, theme gallery or theme installer.
- Recursive selectable-snippet discovery and configurable snippet-folder locations.
- Guaranteeing arbitrary selectors, the entire DOM structure, every layout property or visual correctness of user CSS.
- A custom CSS linter or syntax diagnostics that block all usable styling.
- A new WebDriver/end-to-end test framework.

## Further Notes

- Originating request: [Make the UI customizable with user CSS (#34)](https://github.com/Guillaume-de-Maleprade/citadelle/issues/34). This spec synthesizes the completed design discussion and explicitly approved testing scope. It is ready for agent implementation when the planned post-version-1 work is scheduled.
- The interaction borrows Obsidian's independently enabled CSS snippets. Citadelle's folder and choices are personal across repos rather than scoped to a vault/repo.
- Per-repo personal rules remain a possible future extension. Resource loading is explicitly planned for later; dependency reload and cache behavior need a separate decision then.
- Parser selection, command/startup-option names and persistence keys remain implementation details. Observable behavior above and the compatibility boundary in ADR 0003 are fixed by this spec.
