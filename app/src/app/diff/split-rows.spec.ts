import { DiffLine, FileDiff } from '../commands/commands';
import { showsSplit, splitRows } from './split-rows';

function line(kind: DiffLine['kind'], text = ''): DiffLine {
  return { kind, oldLine: null, newLine: null, text };
}

function file(status: FileDiff['status']): FileDiff {
  return { status, path: 'a.ts', oldPath: null, added: 1, removed: 1, binary: null, hunks: [] };
}

describe('split rows', () => {
  it('shows context on both sides', () => {
    expect(splitRows([line('context'), line('context')])).toEqual([
      { left: 0, right: 0 },
      { left: 1, right: 1 },
    ]);
  });

  it('pairs a removed run with the added run after it, row by row', () => {
    // " a", "-b", "-c", "+B", "+C", " d"
    const lines = [
      line('context'),
      line('removed'),
      line('removed'),
      line('added'),
      line('added'),
      line('context'),
    ];

    expect(splitRows(lines)).toEqual([
      { left: 0, right: 0 },
      { left: 1, right: 3 },
      { left: 2, right: 4 },
      { left: 5, right: 5 },
    ]);
  });

  it('fills the shorter side of unequal runs with blank rows', () => {
    // "-a", "+A", "+B", "+C", " x", "-y", "-z", "+Y"
    const lines = [
      line('removed'),
      line('added'),
      line('added'),
      line('added'),
      line('context'),
      line('removed'),
      line('removed'),
      line('added'),
    ];

    expect(splitRows(lines)).toEqual([
      { left: 0, right: 1 },
      { left: null, right: 2 },
      { left: null, right: 3 },
      { left: 4, right: 4 },
      { left: 5, right: 7 },
      { left: 6, right: null },
    ]);
  });

  it('pairs an added line written before a removed one in the same run', () => {
    expect(splitRows([line('added'), line('removed')])).toEqual([{ left: 1, right: 0 }]);
  });

  it('keeps added and deleted files unified', () => {
    expect(showsSplit(file('M'), false)).toBe(true);
    expect(showsSplit(file('R'), false)).toBe(true);
    expect(showsSplit(file('A'), false)).toBe(false);
    expect(showsSplit(file('D'), false)).toBe(false);
    expect(showsSplit(file('M'), true)).toBe(false);
  });
});
