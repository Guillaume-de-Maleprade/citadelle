import { DiffLine } from '../commands/commands';
import { changedRanges, lineHighlights, markWords, words } from './word-highlights';

function line(kind: DiffLine['kind'], text: string): DiffLine {
  return { kind, oldLine: null, newLine: null, text };
}

describe('words', () => {
  it('splits into words, single punctuation characters and whitespace runs', () => {
    expect(words('let x_1 = foo(a,  "é");')).toEqual([
      'let',
      ' ',
      'x_1',
      ' ',
      '=',
      ' ',
      'foo',
      '(',
      'a',
      ',',
      '  ',
      '"',
      'é',
      '"',
      ')',
      ';',
    ]);
  });
});

describe('changedRanges', () => {
  it('highlights a changed word whole, on each side', () => {
    expect(changedRanges('let count = 1;', 'let total = 1;')).toEqual({
      removed: [[4, 9]],
      added: [[4, 9]],
    });
  });

  it('merges neighbouring changed words into one range', () => {
    expect(changedRanges('foo(ab.cd, e)', 'foo(x, e)')).toEqual({
      removed: [[4, 9]],
      added: [[4, 5]],
    });
  });

  it('highlights an insertion on the added side only, and whitespace changes too', () => {
    expect(changedRanges('a b c d', 'a b new c d')).toEqual({ removed: [], added: [[4, 8]] });
    expect(changedRanges('if (a)  b; c d', 'if (a) b; c d')).toEqual({
      removed: [[6, 8]],
      added: [[6, 7]],
    });
  });

  it('skips a pair less than half unchanged', () => {
    expect(changedRanges('alpha beta gamma', 'one two three')).toBeNull();
    // 9 of 11 characters on each side unchanged.
    expect(changedRanges('aaa bb cccc', 'aaa xx cccc')).not.toBeNull();
  });

  it('skips a line over 1,000 characters', () => {
    const long = `${'a '.repeat(500)}b`;
    expect(long.length).toBe(1001);
    expect(changedRanges(long, `${'a '.repeat(500)}c`)).toBeNull();
    expect(changedRanges(long.slice(1), `${'a '.repeat(500)}`.slice(1) + 'c')).not.toBeNull();
  });
});

describe('lineHighlights', () => {
  it('pairs the i-th removed line with the i-th added line of each change run', () => {
    const highlights = lineHighlights([
      line('context', 'fn main() {'),
      line('removed', 'let a = 1;'),
      line('removed', 'let b = 2;'),
      line('added', 'let a = 3;'),
      line('context', '}'),
      line('removed', 'x(1)'),
      line('added', 'x(2)'),
      line('added', 'y(2)'),
    ]);
    expect(highlights).toEqual([null, [[8, 9]], null, [[8, 9]], null, [[2, 3]], [[2, 3]], null]);
  });
});

describe('markWords', () => {
  it('splits syntax tokens across highlighted and plain parts, keeping their kind', () => {
    expect(
      markWords(
        [
          { kind: 'keyword', text: 'let' },
          { kind: 'plain', text: ' total = ' },
          { kind: 'number', text: '12' },
        ],
        [
          [2, 9],
          [12, 13],
        ],
      ),
    ).toEqual([
      { kind: 'keyword', text: 'le', word: false },
      { kind: 'keyword', text: 't', word: true },
      { kind: 'plain', text: ' total', word: true },
      { kind: 'plain', text: ' = ', word: false },
      { kind: 'number', text: '1', word: true },
      { kind: 'number', text: '2', word: false },
    ]);
  });

  it('leaves tokens whole without ranges', () => {
    expect(markWords([{ kind: 'plain', text: 'a b' }], null)).toEqual([
      { kind: 'plain', text: 'a b', word: false },
    ]);
  });
});
