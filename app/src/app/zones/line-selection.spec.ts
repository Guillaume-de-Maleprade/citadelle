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

  describe('in the split Diff view', () => {
    // Hunk 0: " a", "-b", "-c", "+B", "+C", " d" → rows (a|a) (b|B) (c|C) (d|d);
    // hunk 1: "-x", "+X" → row (x|X).
    const SPLIT: FileDiff = {
      ...FILE,
      hunks: [
        {
          header: '@@ -1,4 +1,4 @@',
          lines: [
            line('context', 'a'),
            line('removed', 'b'),
            line('removed', 'c'),
            line('added', 'B'),
            line('added', 'C'),
            line('context', 'd'),
          ],
        },
        { header: '@@ -10 +10 @@', lines: [line('removed', 'x'), line('added', 'X')] },
      ],
    };

    it('picks only lines of the side the gesture started on', () => {
      const start = pickLine('unstaged', SPLIT, { hunk: 0, line: 1 }, 'removed');

      // Shift-click the right gutter of the last row, in the next hunk.
      const extended = extendLines(start, 'unstaged', SPLIT, { hunk: 1, line: 1 }, 'added');

      expect([...extended!.lines].sort()).toEqual(['0:1', '0:2', '1:0']);
    });

    it('extends by rows, so the other side of a row ends the range at that row', () => {
      const start = pickLine('unstaged', SPLIT, { hunk: 0, line: 3 }, 'added');

      // Drag over the left gutter of the first changed row: "-b", beside "+B".
      const extended = extendLines(start, 'unstaged', SPLIT, { hunk: 0, line: 1 }, 'removed');

      expect([...extended!.lines]).toEqual(['0:3']);
    });

    it('extends upward from the right side, skipping removed lines and context', () => {
      const start = pickLine('unstaged', SPLIT, { hunk: 1, line: 1 }, 'added');

      const extended = extendLines(start, 'unstaged', SPLIT, { hunk: 0, line: 0 }, 'added');

      expect([...extended!.lines].sort()).toEqual(['0:3', '0:4', '1:1']);
    });

    it('picks nothing from a gutter on the other side of the line', () => {
      // The right gutter beside "-b" is "+B"'s; a filler or context press
      // passes the row's other line, which that side can't pick.
      expect(pickLine('unstaged', SPLIT, { hunk: 0, line: 1 }, 'added')).toBeNull();
      expect(pickLine('unstaged', SPLIT, { hunk: 0, line: 3 }, 'removed')).toBeNull();
      expect(pickLine('unstaged', SPLIT, { hunk: 0, line: 0 }, 'removed')).toBeNull();
    });

    it('extends a split selection over both sides from the keyboard or the unified view', () => {
      const start = pickLine('unstaged', SPLIT, { hunk: 0, line: 2 }, 'removed');

      const extended = extendLines(start, 'unstaged', SPLIT, { hunk: 0, line: 3 });

      expect(extended!.side).toBeNull();
      expect([...extended!.lines].sort()).toEqual(['0:2', '0:3']);
    });

    it("keeps a unified selection to its anchor's side once extended in split", () => {
      const start = pickLine('unstaged', SPLIT, { hunk: 0, line: 1 });

      const extended = extendLines(start, 'unstaged', SPLIT, { hunk: 1, line: 0 }, 'removed');

      expect(extended!.side).toBe('removed');
      expect([...extended!.lines].sort()).toEqual(['0:1', '0:2', '1:0']);
    });

    it('starts a new selection on the side given when none is under way', () => {
      const started = extendLines(null, 'unstaged', SPLIT, { hunk: 0, line: 4 }, 'added');

      expect(started!.side).toBe('added');
      expect([...started!.lines]).toEqual(['0:4']);
    });

    it('stages a selection holding both sides as one pick per hunk', () => {
      const unified = extendLines(
        pickLine('unstaged', SPLIT, { hunk: 0, line: 1 }),
        'unstaged',
        SPLIT,
        { hunk: 0, line: 3 },
      )!;

      expect(unified.side).toBeNull();
      expect(linePicks(SPLIT, unified)).toEqual([
        { index: 0, hunk: SPLIT.hunks[0], lines: [1, 2, 3] },
      ]);
    });
  });
});
