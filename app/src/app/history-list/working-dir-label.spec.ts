import { workingDirLabel } from './working-dir-label';

describe('working-directory row label', () => {
  it('reads "No changes" when clean', () => {
    expect(workingDirLabel({ unstaged: 0, staged: 0 })).toBe('No changes');
  });

  it('names both zones when both hold files', () => {
    expect(workingDirLabel({ unstaged: 3, staged: 1 })).toBe('3 unstaged · 1 staged');
  });

  it('names only the zone that holds files', () => {
    expect(workingDirLabel({ unstaged: 2, staged: 0 })).toBe('2 unstaged');
    expect(workingDirLabel({ unstaged: 0, staged: 5 })).toBe('5 staged');
  });

  it('reads nothing until the counts arrive', () => {
    expect(workingDirLabel(null)).toBe('');
  });
});
