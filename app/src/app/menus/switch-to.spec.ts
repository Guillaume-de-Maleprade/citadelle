import { RefChip } from '../commands/commands';
import { switchTargets, switchToEntries } from './switch-to';

const local = (name: string, head = false): RefChip => ({ kind: 'local', name, head });
const remote = (name: string): RefChip => ({ kind: 'remote', name });

describe('Switch to, from a commit row (#135)', () => {
  it('lists local branches but the current one, and remotes with no local twin at the commit', () => {
    expect(
      switchTargets([
        local('feat/x', true),
        local('main'),
        remote('origin/main'),
        remote('origin/feat/y'),
        remote('origin/feat/x'),
        { kind: 'tag', name: 'v1' },
      ]),
    ).toEqual([
      { kind: 'local', name: 'main' },
      { kind: 'remote', name: 'origin/feat/y' },
    ]);
  });

  it('has no entry with nothing to switch to', () => {
    expect(
      switchToEntries([local('main', true), remote('origin/main')], vi.fn(), () => null),
    ).toEqual([]);
  });

  it('gives one branch a flat entry that switches to it', () => {
    const run = vi.fn();
    const [entry] = switchToEntries([remote('origin/topic')], run, () => null);

    expect(entry.label).toBe('Switch to origin/topic');
    expect(entry.children).toBeUndefined();
    entry.run();
    expect(run).toHaveBeenCalledWith({ kind: 'remote', name: 'origin/topic' });
  });

  it('gives two or more a submenu, one item per branch, greyed together', () => {
    const run = vi.fn();
    const entries = switchToEntries([local('a'), local('b')], run, () => 'A run is going');

    expect(entries).toHaveLength(1);
    expect(entries[0].label).toBe('Switch to');
    const items = entries[0].children!;
    expect(items.map((item) => item.label)).toEqual(['a', 'b']);
    expect(items[1].greyed!()).toBe('A run is going');
    items[1].run();
    expect(run).toHaveBeenCalledWith({ kind: 'local', name: 'b' });
  });
});
