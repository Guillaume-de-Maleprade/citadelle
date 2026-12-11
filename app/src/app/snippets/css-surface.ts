/**
 * The supported customization surface (ADR 0003), as Settings' snippet
 * reference lists it. `docs/css-surface.md` publishes the same names with
 * the compatibility rules; keep the two in step.
 */

/** One supported name and what it styles. */
export interface SurfaceName {
  name: string;
  use: string;
}

/** Variables set on `:root`, shared by both modes. */
export const SHARED_VARIABLES: readonly SurfaceName[] = [
  { name: '--font', use: 'UI text font family' },
  { name: '--head', use: 'heading font family' },
  { name: '--mono', use: 'code, SHAs, diffs, logs' },
  {
    name: '--diff-ligatures',
    use: '`font-variant-ligatures` for diff code; `none` turns ligatures off',
  },
  { name: '--radius', use: 'controls and hunks' },
  { name: '--radius-lg', use: 'panes, banners, dialogs' },
  { name: '--gap', use: "space between boxes: panes, zones, file diffs, a card's edge" },
  { name: '--row', use: 'history row height' },
  { name: '--backdrop', use: 'behind a modal dialog' },
];

/** Variables with a value per mode (`:root[data-theme='dark' | 'light']`). */
export const MODE_VARIABLES: readonly SurfaceName[] = [
  { name: '--bg', use: 'window background' },
  { name: '--panel', use: 'pane background' },
  { name: '--panel2', use: 'raised or hovered surfaces' },
  { name: '--line', use: 'borders and separators' },
  { name: '--text', use: 'body text' },
  { name: '--muted', use: 'secondary text' },
  { name: '--accent', use: 'accent colour' },
  { name: '--on-accent', use: 'text on the accent colour' },
  { name: '--accent-soft', use: 'soft accent tint (selection)' },
  { name: '--accent2', use: 'second accent (HEAD chip, markers)' },
  { name: '--warn', use: 'warnings, operation banner, conflicts' },
  { name: '--warn-soft', use: 'soft warning tint' },
  { name: '--tag-bg', use: 'tag chip background' },
  { name: '--tag-text', use: 'tag chip text and outline' },
  { name: '--add', use: 'added lines background' },
  { name: '--add-text', use: 'added lines text' },
  { name: '--del', use: 'removed lines background' },
  { name: '--del-text', use: 'removed lines text, errors' },
  { name: '--add-word', use: 'word highlights in added lines' },
  { name: '--del-word', use: 'word highlights in removed lines' },
  { name: '--sel', use: 'picked diff lines' },
  { name: '--shadow', use: 'floating overlays' },
  { name: '--shadow-card', use: 'cards' },
  { name: '--scroll-thumb', use: 'scrollbar thumb' },
  { name: '--scroll-thumb-hover', use: 'scrollbar thumb on hover or drag' },
  ...Array.from({ length: 8 }, (_, lane) => ({
    name: `--lane-${lane}`,
    use:
      lane === 0
        ? "commit graph lane 0: HEAD's first-parent chain (the accent by default)"
        : 'the other commit graph lanes, in the order they open',
  })),
];

/** Parts, matched with `[data-ui~="<name>"]`. */
export const PARTS: readonly SurfaceName[] = [
  { name: 'title-bar', use: 'the title bar' },
  { name: 'tab-row', use: 'the tab row under the title bar' },
  { name: 'tab', use: 'one tab: its repo folder name and ✕' },
  { name: 'tab-group', use: "a tab group's chip: its name or colored dot" },
  { name: 'repo-switcher', use: 'the repo switcher: in an empty tab and the Ctrl+O popup' },
  { name: 'toolbar', use: 'the toolbar row under the title bar' },
  { name: 'toolbar-more', use: "the toolbar's ⋯ button holding the actions that don't fit" },
  { name: 'action', use: 'an action button anywhere' },
  { name: 'operation-banner', use: 'the merge/rebase/… banner' },
  { name: 'trust-banner', use: 'the "repo file not trusted" banner' },
  { name: 'workspace', use: 'the area holding the panes' },
  { name: 'branch-tree-toggle', use: 'the toolbar button that shows and hides the branch tree' },
  { name: 'branch-tree', use: 'the branch tree pane, with its divider' },
  { name: 'branch-panel', use: 'the tree panel with its filter and rows' },
  { name: 'branch-row', use: 'one branch tree row' },
  { name: 'history', use: 'the history pane' },
  { name: 'history-row', use: 'one history row' },
  { name: 'file-count', use: "a history row's count of changed files" },
  { name: 'ref-chip', use: 'a branch or tag chip: history row, commit details' },
  { name: 'chip-pill', use: "the +N pill holding a history row's folded chips" },
  { name: 'history-scope', use: 'the bar at the top of the history list' },
  { name: 'history-graph', use: "a history row's slice of the commit graph" },
  { name: 'graph-dot', use: "a commit's dot in the graph; a merge's toggles it" },
  { name: 'divider', use: 'a draggable divider' },
  { name: 'commit-details', use: 'the commit details pane' },
  { name: 'changes', use: 'the working-directory changes pane' },
  { name: 'zone', use: 'one zone (data-zone="unstaged" or "staged")' },
  { name: 'stats-chip', use: "a file list's size: file count and +N −N lines" },
  { name: 'file-diff', use: "one file's diff card" },
  { name: 'commit-box', use: 'the commit box' },
  { name: 'commit-button', use: 'the Commit button' },
  { name: 'context-menu', use: 'a context menu' },
  { name: 'menu-item', use: 'a context menu entry' },
  { name: 'command-palette', use: 'the command palette' },
  { name: 'palette-entry', use: 'a palette entry' },
  { name: 'action-dialog', use: "an action's inputs or confirm dialog" },
  { name: 'actions-list', use: 'the actions list dialog' },
  { name: 'action-editor', use: 'the action editor' },
  { name: 'remove-action-dialog', use: 'the Remove action confirm' },
  { name: 'trust-review', use: 'the repo file review dialog' },
  { name: 'run-log', use: 'the Run log drawer' },
  { name: 'toasts', use: 'the notification stack' },
  { name: 'toast', use: 'one notification' },
  { name: 'tooltip', use: 'an action tooltip' },
];

/** States, boolean attributes on a part, matched with `[data-ui-<state>]`. */
export const STATES: readonly SurfaceName[] = [
  {
    name: 'data-ui-selected',
    use: 'selected: history-row, branch-row, file-diff, palette-entry; the shown tab',
  },
  { name: 'data-ui-current', use: 'the checked-out branch: branch-row, ref-chip' },
  { name: 'data-ui-greyed', use: "can't run now: action, commit-button, menu-item, palette-entry" },
  { name: 'data-ui-conflicted', use: 'unresolved conflict: file-diff' },
  {
    name: 'data-ui-collapsed',
    use: 'collapsed: a merge (graph-dot), a tab group (tab-group), a zone (zone)',
  },
  { name: 'data-ui-running', use: 'run in progress: action in the commit box, tab' },
  { name: 'data-ui-changed', use: 'a background tab whose repo changed: tab' },
];

/** What the reference copies for a part. */
export function partSelector(name: string): string {
  return `[data-ui~="${name}"]`;
}

/** What the reference copies for a state. */
export function stateSelector(name: string): string {
  return `[${name}]`;
}
