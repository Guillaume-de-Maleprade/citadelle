import { Commit } from '../commands/commands';
import {
  HistorySelection,
  WORKING_DIR,
  click,
  extendBy,
  extendTo,
  isSelected,
  jumpTo,
  keepBySha,
  moveBy,
  rightClick,
  selectedShas,
  toggle,
} from './history-selection';

/** Newest first, as git lists them: c0 is the newest. */
const COMMITS: Commit[] = Array.from({ length: 6 }, (_, i) => ({
  sha: `c${i}`,
  subject: `commit ${i}`,
  authorName: 'Ada',
  authorTime: 100 - i,
  parents: [],
  refs: [],
  head: false,
  files: 0,
}));
const COUNT = COMMITS.length;

const picked = (selection: HistorySelection) =>
  [WORKING_DIR, ...COMMITS.map((_, i) => i)].filter((row) => isSelected(selection, row));

describe('history selection', () => {
  const start = click(WORKING_DIR);

  it('starts on the working-directory row, which fills no shas', () => {
    expect(picked(start)).toEqual([WORKING_DIR]);
    expect(selectedShas(start, COMMITS)).toEqual([]);
  });

  it('click selects one row', () => {
    expect(picked(click(3))).toEqual([3]);
  });

  it('Ctrl+click toggles commits in and out', () => {
    const two = toggle(toggle(click(1), 3), 4);
    expect(picked(two)).toEqual([1, 3, 4]);
    expect(picked(toggle(two, 3))).toEqual([1, 4]);
  });

  it('Ctrl+click never leaves nothing selected', () => {
    expect(picked(toggle(click(2), 2))).toEqual([2]);
  });

  it('keeps the working-directory row out of a multi-selection', () => {
    expect(picked(toggle(click(1), WORKING_DIR))).toEqual([WORKING_DIR]);
    expect(picked(toggle(start, 2))).toEqual([2]);
    expect(picked(extendTo(click(2), WORKING_DIR))).toEqual([WORKING_DIR]);
    expect(picked(extendTo(start, 2))).toEqual([2]);
  });

  it('Shift+click extends a range from the last clicked row', () => {
    expect(picked(extendTo(click(1), 4))).toEqual([1, 2, 3, 4]);
    expect(picked(extendTo(extendTo(click(3), 5), 1))).toEqual([1, 2, 3]);
  });

  it('Shift+click after Ctrl+click ranges from the toggled row', () => {
    expect(picked(extendTo(toggle(click(0), 4), 2))).toEqual([2, 3, 4]);
  });

  it('fills shas oldest first', () => {
    expect(selectedShas(extendTo(click(1), 3), COMMITS)).toEqual(['c3', 'c2', 'c1']);
    expect(selectedShas(toggle(click(4), 0), COMMITS)).toEqual(['c4', 'c0']);
  });

  it('↑/↓ move one row, between the working-directory row and the oldest loaded commit', () => {
    expect(picked(moveBy(start, 1, COUNT))).toEqual([0]);
    expect(picked(moveBy(click(0), -1, COUNT))).toEqual([WORKING_DIR]);
    expect(picked(moveBy(start, -1, COUNT))).toEqual([WORKING_DIR]);
    expect(picked(moveBy(click(5), 1, COUNT))).toEqual([5]);
    expect(picked(moveBy(extendTo(click(1), 3), 1, COUNT))).toEqual([4]);
  });

  it('Shift+↑/↓ extend the range from the anchor, never onto the working-directory row', () => {
    const down = extendBy(extendBy(click(2), 1, COUNT), 1, COUNT);
    expect(picked(down)).toEqual([2, 3, 4]);
    expect(picked(extendBy(down, -1, COUNT))).toEqual([2, 3]);
    expect(picked(extendBy(extendBy(click(0), -1, COUNT), -1, COUNT))).toEqual([0]);
    expect(picked(extendBy(click(5), 1, COUNT))).toEqual([5]);
  });

  it('Shift+↓ from the working-directory row picks the newest commit', () => {
    expect(picked(extendBy(start, 1, COUNT))).toEqual([0]);
    expect(picked(extendBy(start, -1, COUNT))).toEqual([WORKING_DIR]);
  });

  it('Home and End jump to the newest and the oldest loaded commit', () => {
    expect(picked(jumpTo('newest', COUNT))).toEqual([0]);
    expect(picked(jumpTo('oldest', COUNT))).toEqual([5]);
  });

  it('right-clicking a selected commit keeps the multi-selection for its menu', () => {
    const several = extendTo(click(1), 3);
    expect(picked(rightClick(several, 2))).toEqual([1, 2, 3]);
  });

  it('right-clicking a row outside the selection selects it alone', () => {
    expect(picked(rightClick(extendTo(click(1), 3), 5))).toEqual([5]);
    expect(picked(rightClick(click(1), WORKING_DIR))).toEqual([WORKING_DIR]);
  });

  it('with no commits, every key stays on the working-directory row', () => {
    expect(picked(moveBy(start, 1, 0))).toEqual([WORKING_DIR]);
    expect(picked(extendBy(start, 1, 0))).toEqual([WORKING_DIR]);
    expect(picked(jumpTo('newest', 0))).toEqual([WORKING_DIR]);
    expect(picked(jumpTo('oldest', 0))).toEqual([WORKING_DIR]);
  });
});

describe('keeping the selection across a refresh', () => {
  const commit = (sha: string): Commit => ({
    sha,
    subject: sha,
    authorName: 'Ada',
    authorTime: 0,
    parents: [],
    refs: [],
    head: false,
    files: 0,
  });
  const before = ['c', 'b', 'a'].map(commit);

  it('follows the selected commits by SHA when new commits appear above', () => {
    const after = ['e', 'd', 'c', 'b', 'a'].map(commit);
    const selection = { anchor: 0, cursor: 1, rows: new Set([0, 1]) };

    const kept = keepBySha(selection, before, after);

    expect(kept).toEqual({ anchor: 2, cursor: 3, rows: new Set([2, 3]) });
  });

  it('drops commits that are gone and keeps the rest', () => {
    const after = ['c2', 'b', 'a'].map(commit);
    const selection = { anchor: 0, cursor: 0, rows: new Set([0, 1]) };

    const kept = keepBySha(selection, before, after);

    expect(kept).toEqual({ anchor: 1, cursor: 1, rows: new Set([1]) });
  });

  it('falls back to the working-directory row when no selected commit survives', () => {
    // An amend: the selected tip was rewritten.
    const after = ['c2', 'b', 'a'].map(commit);

    expect(keepBySha(click(0), before, after)).toEqual(click(WORKING_DIR));
  });

  it('keeps the working-directory row selected', () => {
    expect(keepBySha(click(WORKING_DIR), before, [])).toEqual(click(WORKING_DIR));
  });
});
