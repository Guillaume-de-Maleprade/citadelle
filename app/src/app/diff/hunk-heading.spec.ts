import { DiffLine, Hunk } from '../commands/commands';
import { hunkHeading } from './hunk-heading';

function hunk(header: string, ...kinds: DiffLine['kind'][]): Hunk {
  return {
    header,
    lines: kinds.map((kind) => ({ kind, oldLine: null, newLine: null, text: '' })),
  };
}

describe('hunkHeading', () => {
  it('names a wholly added file with its line count', () => {
    expect(hunkHeading(hunk('@@ -0,0 +1,185 @@', 'added'), 'added')).toEqual({
      label: 'New file · 185 lines',
      context: '',
      raw: '@@ -0,0 +1,185 @@',
    });
    expect(hunkHeading(hunk('@@ -0,0 +1 @@', 'added'), 'added').label).toBe('New file · 1 line');
  });

  it('names a wholly deleted file with its line count', () => {
    expect(hunkHeading(hunk('@@ -1,40 +0,0 @@', 'removed'), 'deleted').label).toBe(
      'Deleted file · 40 lines',
    );
  });

  it('gives the new file lines of a hunk that only adds lines', () => {
    expect(hunkHeading(hunk('@@ -18,6 +18,9 @@', 'context', 'added'), null).label).toBe(
      'Lines 18–26',
    );
  });

  it('gives the old file lines of a hunk that only removes lines', () => {
    expect(hunkHeading(hunk('@@ -10,4 +10,3 @@', 'context', 'removed'), null).label).toBe(
      'Lines 10–13',
    );
  });

  it('gives the new file lines of a mixed hunk', () => {
    const mixed = hunk('@@ -18,8 +18,9 @@', 'context', 'removed', 'added', 'added');
    expect(hunkHeading(mixed, null).label).toBe('Lines 18–26');
  });

  it('says "Line n" for a one-line range', () => {
    expect(hunkHeading(hunk('@@ -5 +5 @@', 'removed', 'added'), null).label).toBe('Line 5');
    expect(hunkHeading(hunk('@@ -7,1 +6,0 @@', 'removed'), null).label).toBe('Line 7');
  });

  it("keeps Git's function context after the second @@", () => {
    expect(hunkHeading(hunk('@@ -10,3 +10,3 @@ fn main() {', 'added'), null)).toEqual({
      label: 'Lines 10–12',
      context: 'fn main() {',
      raw: '@@ -10,3 +10,3 @@ fn main() {',
    });
  });

  it('shows no context when Git gives none', () => {
    expect(hunkHeading(hunk('@@ -10,3 +10,3 @@ ', 'added'), null).context).toBe('');
  });

  it('falls back to the raw line when it cannot read it', () => {
    expect(hunkHeading(hunk('@@', 'added'), null)).toEqual({ label: '@@', context: '', raw: '@@' });
  });
});
