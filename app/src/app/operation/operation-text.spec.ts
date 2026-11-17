import { Operation } from '../commands/commands';
import {
  Segment,
  bannerStatus,
  conflictStatus,
  continueLabel,
  continueTooltip,
  lockLine,
  prefillHint,
  switcherLabel,
} from './operation-text';

/** Segments as one string, code chips in backticks. */
function plain(segments: Segment[]): string {
  return segments.map((s) => (s.code ? `\`${s.text}\`` : s.text)).join('');
}

function op(changes: Partial<Operation>): Operation {
  return {
    kind: 'merge',
    branch: null,
    onto: null,
    commit: null,
    step: null,
    canSkip: false,
    message: null,
    stoppedAt: null,
    ...changes,
  };
}

describe('bannerStatus', () => {
  it('names both branches of a merge', () => {
    expect(plain(bannerStatus(op({ kind: 'merge', branch: 'feature', onto: 'main' })))).toBe(
      'Merging `feature` into `main`',
    );
  });

  it('gives a rebase its branches and step', () => {
    const rebase = op({
      kind: 'rebase',
      branch: 'feature',
      onto: 'main',
      step: { current: 3, total: 7 },
    });
    expect(plain(bannerStatus(rebase))).toBe('Rebasing `feature` onto `main` · step 3 of 7');
  });

  it('names the picked or reverted commit, with the sequence count', () => {
    expect(plain(bannerStatus(op({ kind: 'cherryPick', commit: 'a1b2c3d' })))).toBe(
      'Cherry-picking `a1b2c3d`',
    );
    const sequence = op({ kind: 'revert', commit: 'a1b2c3d', step: { current: 2, total: 5 } });
    expect(plain(bannerStatus(sequence))).toBe('Reverting `a1b2c3d` · 2 of 5');
  });

  it('counts git am patches', () => {
    expect(plain(bannerStatus(op({ kind: 'am', step: { current: 2, total: 4 } })))).toBe(
      'Applying patches · step 2 of 4',
    );
  });

  it('leaves out a branch it does not know', () => {
    expect(plain(bannerStatus(op({ kind: 'rebase', onto: 'main' })))).toBe('Rebasing onto `main`');
  });
});

describe('conflictStatus', () => {
  it('counts conflicted files, or says none are left', () => {
    expect(conflictStatus(1)).toEqual({ text: '· 1 conflicted file', resolved: false });
    expect(conflictStatus(3)).toEqual({ text: '· 3 conflicted files', resolved: false });
    expect(conflictStatus(0)).toEqual({ text: '· no conflicts left', resolved: true });
  });
});

describe('continue', () => {
  it('names the operation it continues', () => {
    expect(continueLabel('rebase')).toBe('Continue rebase');
    expect(continueLabel('cherryPick')).toBe('Continue cherry-pick');
    expect(continueLabel('am')).toBe('Continue git am');
  });

  it('asks for the conflicts to be resolved first', () => {
    expect(continueTooltip(2)).toBe('Resolve 2 conflicted files first');
    expect(continueTooltip(1)).toBe('Resolve 1 conflicted file first');
  });
});

describe('switcher', () => {
  it('reads "Rebasing feature" during a rebase', () => {
    expect(plain(switcherLabel(op({ kind: 'rebase', branch: 'feature' }), 'feature'))).toBe(
      'Rebasing `feature`',
    );
  });

  it('reads "main · merging" during a merge', () => {
    expect(plain(switcherLabel(op({ kind: 'merge' }), 'main'))).toBe('`main` · merging');
  });

  it('locks the branch list until the operation ends', () => {
    expect(lockLine('rebase')).toBe('Finish or abort the rebase first');
    expect(lockLine('merge')).toBe('Finish or abort the merge first');
    expect(lockLine('cherryPick')).toBe('Finish or abort the cherry-pick first');
  });
});

describe('prefillHint', () => {
  it('names where a merge message came from', () => {
    expect(plain(prefillHint(op({ kind: 'merge', message: 'Merge' })))).toBe(
      'Pre-filled from MERGE_MSG. Edit freely.',
    );
  });

  it('names the commit a rebase stopped at', () => {
    const rebase = op({ kind: 'rebase', stoppedAt: { sha: 'a1b2c3d', subject: 'Add login' } });
    expect(plain(prefillHint(rebase))).toBe('Stopped at `a1b2c3d` Add login');
  });
});
