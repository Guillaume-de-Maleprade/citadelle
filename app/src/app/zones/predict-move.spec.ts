import { WorkingDirChanges, ZoneFile } from '../commands/commands';
import { predictMove } from './predict-move';

function file(path: string, changes: Partial<ZoneFile> = {}): ZoneFile {
  return {
    status: 'M',
    path,
    oldPath: null,
    added: 1,
    removed: 0,
    binary: null,
    untracked: false,
    hunks: [],
    ...changes,
  };
}

const paths = (files: ZoneFile[]) => files.map((f) => f.path);

describe('predictMove', () => {
  const changes: WorkingDirChanges = {
    unstaged: [file('a.txt'), file('c.txt', { status: 'A', untracked: true }), file('d.txt')],
    staged: [file('b.txt', { status: 'A' }), file('d.txt', { added: 9 })],
    conflicted: [],
  };

  it('moves staged files to Staged, in path order, an untracked one as an addition', () => {
    const next = predictMove(changes, 'unstaged', new Set(['a.txt', 'c.txt']));

    expect(paths(next.unstaged)).toEqual(['d.txt']);
    expect(paths(next.staged)).toEqual(['a.txt', 'b.txt', 'c.txt', 'd.txt']);
    expect(next.staged[2].untracked).toBe(false);
  });

  it('keeps the other zone’s entry of a file split across both', () => {
    const next = predictMove(changes, 'unstaged', new Set(['d.txt']));

    expect(next.staged.filter((f) => f.path === 'd.txt')).toEqual([changes.staged[1]]);
  });

  it('unstages an addition as an untracked file', () => {
    const next = predictMove(changes, 'staged', new Set(['b.txt']));

    expect(next.unstaged.find((f) => f.path === 'b.txt')?.untracked).toBe(true);
  });

  it('leaves a staged rename for git to split', () => {
    const renamed = { ...changes, staged: [file('new.txt', { status: 'R', oldPath: 'old.txt' })] };

    expect(predictMove(renamed, 'staged', new Set(['new.txt']))).toBe(renamed);
  });
});
