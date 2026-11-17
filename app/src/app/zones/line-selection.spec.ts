import { DiffLine, FileDiff } from '../commands/commands';
import { extendLines, hasLinesIn, linePicks, pickLine } from './line-selection';

function line(kind: DiffLine['kind'], text: string): DiffLine {
  return { kind, oldLine: null, newLine: null, text };
}

// Hunk 0: " a", "-b", "+B", " c"; hunk 1: " x", "+y", "-z".
const FILE: FileDiff = {
  status: 'M',
  path: 'a.txt',
  oldPath: null,
  added: 2,
  removed: 2,
  binary: null,
  hunks: [
    {
      header: '@@ -1,3 +1,3 @@',
      lines: [line('context', 'a'), line('removed', 'b'), line('added', 'B'), line('context', 'c')],
    },
    {
      header: '@@ -10,2 +10,2 @@',
      lines: [line('context', 'x'), line('added', 'y'), line('removed', 'z')],
    },
  ],
};

describe('line selection', () => {
  it('picks one changed line on click, and nothing on a context line', () => {
    const picked = pickLine('unstaged', FILE, { hunk: 0, line: 1 });

    expect([...picked!.lines]).toEqual(['0:1']);
    expect(pickLine('unstaged', FILE, { hunk: 0, line: 0 })).toBeNull();
  });

  it('extends across hunks over changed lines only, in either direction', () => {
    const start = pickLine('unstaged', FILE, { hunk: 1, line: 1 });

    const extended = extendLines(start, 'unstaged', FILE, { hunk: 0, line: 2 });

    expect([...extended!.lines].sort()).toEqual(['0:2', '1:1']);
    expect(extended!.anchor).toEqual({ hunk: 1, line: 1 });
  });

  it('starts over when the gesture moves to another file or zone', () => {
    const start = pickLine('unstaged', FILE, { hunk: 0, line: 1 });

    const other = extendLines(start, 'staged', FILE, { hunk: 1, line: 2 });

    expect(other!.zone).toBe('staged');
    expect([...other!.lines]).toEqual(['1:2']);
  });

  it('turns the selection into one pick per touched hunk', () => {
    const start = pickLine('unstaged', FILE, { hunk: 0, line: 2 });
    const selection = extendLines(start, 'unstaged', FILE, { hunk: 1, line: 1 })!;

    expect(linePicks(FILE, selection)).toEqual([
      { index: 0, hunk: FILE.hunks[0], lines: [2] },
      { index: 1, hunk: FILE.hunks[1], lines: [1] },
    ]);
    expect(hasLinesIn(selection, 'unstaged', 'a.txt', 1)).toBe(true);
    expect(hasLinesIn(selection, 'staged', 'a.txt', 1)).toBe(false);
  });
});
