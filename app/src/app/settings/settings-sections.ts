/**
 * The settings sections (see `GLOSSARY.md`), in the order the list on the
 * left shows them, each with its Lucide icon.
 */
export const SETTINGS_SECTIONS = [
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'history', label: 'History', icon: 'git-graph' },
  { id: 'diffs', label: 'Diffs', icon: 'diff' },
  { id: 'tabs', label: 'Tabs', icon: 'app-window' },
  { id: 'branch-tree', label: 'Branch tree', icon: 'folder-tree' },
  { id: 'actions', label: 'Actions', icon: 'zap' },
  { id: 'snippets', label: 'CSS snippets', icon: 'file-code' },
  { id: 'command-line', label: 'Command line', icon: 'square-terminal' },
  { id: 'about', label: 'About', icon: 'info' },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['id'];

/**
 * Where a key moves in a list of `count` entries from `index`: ↑/↓ (and, for
 * a horizontal list, ←/→) step and wrap, Home/End jump to the ends; `null`
 * for any other key.
 */
export function stepIndex(
  key: string,
  index: number,
  count: number,
  orientation: 'vertical' | 'both',
): number | null {
  const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
  if (orientation === 'both') Object.assign(steps, { ArrowRight: 1, ArrowLeft: -1 });
  if (key in steps) return (index + steps[key] + count) % count;
  if (orientation === 'vertical' && key === 'Home') return 0;
  if (orientation === 'vertical' && key === 'End') return count - 1;
  return null;
}
