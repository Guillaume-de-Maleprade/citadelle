import { rankEntries, selectionHeader } from './palette-list';

describe('command palette ranking', () => {
  const entries = [
    { id: 'hidden-id', label: 'Zebra', description: 'fetch changes', greyed: null },
    { id: 'fetch', label: 'Fetch', description: null, greyed: null },
    { id: 'grey', label: 'Fetch all', description: null, greyed: 'Needs a repo' },
  ];
  it('matches label before description, ignores ids, and keeps greyed entries below runnable ones', () => {
    expect(rankEntries('fch', entries, []).map((e) => e.id)).toEqual([
      'fetch',
      'hidden-id',
      'grey',
    ]);
    expect(rankEntries('hidden-id', entries, [])).toEqual([]);
  });
  it('puts five session recents first within runnable entries, then sorts alphabetically', () => {
    expect(rankEntries('', entries, ['grey', 'hidden-id']).map((e) => e.id)).toEqual([
      'hidden-id',
      'fetch',
      'grey',
    ]);
  });
});

describe('palette selection header', () => {
  it('shortens commit shas and caps file names with a remaining count', () => {
    expect(selectionHeader({ kind: 'commits', shas: ['a1b2c3d456', 'e4f5g6h789'] })).toBe(
      '2 commits · a1b2c3d, e4f5g6h',
    );
    expect(
      selectionHeader({ kind: 'files', files: ['src/a.ts', 'src/b.ts', 'c', 'd'], sha: null }),
    ).toBe('4 files · src/a.ts, src/b.ts, c +1 more');
    expect(selectionHeader({ kind: 'files', files: ['src/app.ts'], sha: 'a1b2c3d456' })).toBe(
      'file · src/app.ts in a1b2c3d',
    );
    expect(selectionHeader({ kind: 'nothing' })).toBe('Nothing selected');
    expect(selectionHeader({ kind: 'branch', branch: 'feature/x' })).toBe('branch · feature/x');
  });
});
