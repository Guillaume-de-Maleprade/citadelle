import { TreeRef } from '../commands/commands';
import { shownRefs } from './branch-visibility';

const ref = (kind: TreeRef['kind'], name: string, current = false): TreeRef => ({
  kind,
  name,
  fullName: `refs/${{ local: 'heads', remote: 'remotes', tag: 'tags' }[kind]}/${name}`,
  sha: '0'.repeat(40),
  current,
  ahead: 0,
  behind: 0,
});

describe('branch visibility', () => {
  it('shows local branches and tags, and hides remote branches, by default', () => {
    const refs = [
      ref('local', 'topic'),
      ref('local', 'feature/x'),
      ref('remote', 'origin/topic'),
      ref('tag', 'v1'),
    ];

    expect(shownRefs({ refs, main: null })).toEqual([
      'refs/heads/topic',
      'refs/heads/feature/x',
      'refs/tags/v1',
    ]);
  });

  it('always shows main, even when its section is hidden', () => {
    const refs = [ref('remote', 'origin/main'), ref('remote', 'origin/other')];

    expect(shownRefs({ refs, main: 'refs/remotes/origin/main' })).toEqual([
      'refs/remotes/origin/main',
    ]);
  });

  it("always shows HEAD's branch", () => {
    const refs = [ref('local', 'main'), ref('local', 'topic', true)];

    expect(shownRefs({ refs, main: 'refs/heads/main' })).toEqual([
      'refs/heads/main',
      'refs/heads/topic',
    ]);
  });

  it('shows nothing extra in a repo without refs: HEAD alone', () => {
    expect(shownRefs({ refs: [], main: null })).toEqual([]);
  });
});
