export const RESERVED_KEYS = [
  ['ctrl+p', 'palette'],
  ['f5', 'refresh'],
  ['ctrl+b', 'toggle-branch-tree'],
  ['ctrl+shift+b', 'switch-branch'],
  ['ctrl+o', 'switch-repo'],
  ['ctrl+t', 'new-tab'],
  ['ctrl+w', 'close-tab'],
  ['ctrl+shift+tab', 'previous-tab'],
  ['ctrl+tab', 'next-tab'],
  ['alt+1', 'tab-1'],
  ['alt+2', 'tab-2'],
  ['alt+3', 'tab-3'],
  ['alt+4', 'tab-4'],
  ['alt+5', 'tab-5'],
  ['alt+6', 'tab-6'],
  ['alt+7', 'tab-7'],
  ['alt+8', 'tab-8'],
  ['alt+9', 'tab-9'],
  ['ctrl+enter', 'commit'],
  ['ctrl+1', 'focus-branches'],
  ['ctrl+2', 'focus-history'],
  ['ctrl+3', 'focus-details'],
  ['ctrl+4', 'focus-commit'],
  ['ctrl+,', 'settings'],
  ['ctrl+shift+a', 'actions-list'],
  ['escape', 'escape'],
] as const;
export type ReservedCommand = (typeof RESERVED_KEYS)[number][1];

export function matchesShortcut(shortcut: string, event: KeyboardEvent): boolean {
  if (event.metaKey || event.isComposing || event.getModifierState?.('AltGraph')) return false;
  const parts = shortcut.endsWith('++')
    ? [...shortcut.slice(0, -2).split('+'), '+']
    : shortcut.split('+');
  const key = parts.pop()!;
  if (
    event.ctrlKey !== parts.includes('ctrl') ||
    event.altKey !== parts.includes('alt') ||
    event.shiftKey !== parts.includes('shift')
  )
    return false;
  if (/^[0-9]$/.test(key)) return event.code === `Digit${key}`;
  const named: Record<string, string> = {
    ' ': 'space',
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
  };
  return (named[event.key] ?? event.key).toLowerCase() === key;
}

export function reservedCommand(event: KeyboardEvent): ReservedCommand | null {
  return RESERVED_KEYS.find(([key]) => matchesShortcut(key, event))?.[1] ?? null;
}

export function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
  );
}
