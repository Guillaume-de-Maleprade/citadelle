import { matchesShortcut, reservedCommand } from './keymap';

describe('keyboard map', () => {
  it('reserves every specified combination, with physical digits on AZERTY', () => {
    for (const [key, command] of [
      ['p', 'palette'],
      ['b', 'toggle-branch-tree'],
      ['o', 'switch-repo'],
      [',', 'settings'],
      ['Enter', 'commit'],
    ] as const) {
      expect(reservedCommand(new KeyboardEvent('keydown', { key, ctrlKey: true }))).toBe(command);
    }
    for (const [code, key, command] of [
      ['Digit1', '&', 'focus-branches'],
      ['Digit2', 'é', 'focus-history'],
      ['Digit3', '"', 'focus-details'],
      ['Digit4', "'", 'focus-commit'],
    ] as const) {
      expect(reservedCommand(new KeyboardEvent('keydown', { key, code, ctrlKey: true }))).toBe(
        command,
      );
    }
    expect(
      reservedCommand(new KeyboardEvent('keydown', { key: 'B', ctrlKey: true, shiftKey: true })),
    ).toBe('switch-branch');
    expect(
      reservedCommand(new KeyboardEvent('keydown', { key: 'A', ctrlKey: true, shiftKey: true })),
    ).toBe('actions-list');
    expect(reservedCommand(new KeyboardEvent('keydown', { key: 'F5' }))).toBe('refresh');
    expect(reservedCommand(new KeyboardEvent('keydown', { key: 'Escape' }))).toBe('escape');
    expect(
      reservedCommand(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true })),
    ).toBeNull();
  });
  it('matches typed letters and punctuation, physical digits, and exact modifiers', () => {
    expect(
      matchesShortcut(
        'ctrl+a',
        new KeyboardEvent('keydown', { key: 'a', code: 'KeyQ', ctrlKey: true }),
      ),
    ).toBe(true);
    expect(
      matchesShortcut(
        'ctrl+,',
        new KeyboardEvent('keydown', { key: ',', code: 'KeyM', ctrlKey: true }),
      ),
    ).toBe(true);
    expect(
      matchesShortcut(
        'ctrl+1',
        new KeyboardEvent('keydown', { key: '&', code: 'Digit1', ctrlKey: true }),
      ),
    ).toBe(true);
    expect(
      matchesShortcut(
        'ctrl+a',
        new KeyboardEvent('keydown', { key: 'A', ctrlKey: true, shiftKey: true }),
      ),
    ).toBe(false);
    expect(
      matchesShortcut(
        'ctrl+a',
        new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, metaKey: true }),
      ),
    ).toBe(false);
    expect(
      matchesShortcut(
        'ctrl+a',
        new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, isComposing: true }),
      ),
    ).toBe(false);
    expect(
      matchesShortcut('ctrl++', new KeyboardEvent('keydown', { key: '+', ctrlKey: true })),
    ).toBe(true);
  });
});
