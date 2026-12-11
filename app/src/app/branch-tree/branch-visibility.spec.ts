import { TreeRef } from '../commands/commands';
import { VisibilityInput, eyeState, shownRefs, toggleBranch } from './branch-visibility';

const ref = (kind: TreeRef['kind'], name: string, current = false): TreeRef => ({
  kind,
  name,
  fullName: `refs/${{ local: 'heads', remote: 'remotes', tag: 'tags' }[kind]}/${name}`,
  sha: '0'.repeat(40),
  current,
  ahead: 0,
  behind: 0,
});

const input = (refs: TreeRef[], more: Partial<VisibilityInput> = {}): VisibilityInput => ({
  refs,
  main: null,
  pins: [],
  choices: {},
  ...more,
});

describe('branch visibility', () => {
  it('shows local branches and tags, and hides remote branches, by default', () => {
    const refs = [
      ref('local', 'topic'),
      ref('local', 'feature/x'),
      ref('remote', 'origin/topic'),
      ref('tag', 'v1'),
    ];

    expect(shownRefs(input(refs))).toEqual([
      'refs/heads/topic',
      'refs/heads/feature/x',
      'refs/tags/v1',
    ]);
  });

  it('always shows main, even when its section is hidden', () => {
    const refs = [ref('remote', 'origin/main'), ref('remote', 'origin/other')];

    expect(shownRefs(input(refs, { main: 'refs/remotes/origin/main' }))).toEqual([
      'refs/remotes/origin/main',
    ]);
  });

  it("always shows HEAD's branch", () => {
    const refs = [ref('local', 'main'), ref('local', 'topic', true)];

    expect(shownRefs(input(refs, { main: 'refs/heads/main' }))).toEqual([
      'refs/heads/main',
      'refs/heads/topic',
    ]);
  });

  it('shows nothing extra in a repo without refs: HEAD alone', () => {
    expect(shownRefs(input([]))).toEqual([]);
  });

  it("follows a branch's own choice over its section default", () => {
    const refs = [ref('local', 'topic'), ref('remote', 'origin/topic'), ref('tag', 'v1')];
    const choices = { 'refs/heads/topic': false, 'refs/remotes/origin/topic': true };

    expect(shownRefs(input(refs, { choices }))).toEqual([
      'refs/remotes/origin/topic',
      'refs/tags/v1',
    ]);
  });

  it('keeps HEAD, main and pinned branches shown over a choice to hide them', () => {
    const refs = [
      ref('local', 'main'),
      ref('local', 'topic', true),
      ref('remote', 'origin/pinned'),
    ];
    const choices = {
      'refs/heads/main': false,
      'refs/heads/topic': false,
      'refs/remotes/origin/pinned': false,
    };
    const visibility = input(refs, {
      main: 'refs/heads/main',
      pins: ['refs/remotes/origin/pinned'],
      choices,
    });

    expect(shownRefs(visibility)).toEqual([
      'refs/heads/main',
      'refs/heads/topic',
      'refs/remotes/origin/pinned',
    ]);
    expect(refs.map((r) => eyeState(r, visibility))).toEqual([
      { state: 'locked', reason: 'main' },
      { state: 'locked', reason: 'head' },
      { state: 'locked', reason: 'pinned' },
    ]);
  });

  it('ignores a choice for a branch that no longer exists', () => {
    const refs = [ref('local', 'topic')];

    expect(shownRefs(input(refs, { choices: { 'refs/heads/gone': true } }))).toEqual([
      'refs/heads/topic',
    ]);
  });

  it('shows the eye of a free branch on or off', () => {
    const refs = [ref('local', 'topic'), ref('remote', 'origin/topic')];
    const visibility = input(refs);

    expect(refs.map((r) => eyeState(r, visibility))).toEqual([{ state: 'on' }, { state: 'off' }]);
  });

  it('toggling a branch saves its own choice, the opposite of what shows', () => {
    const refs = [ref('local', 'topic'), ref('remote', 'origin/topic')];
    let visibility = input(refs);

    visibility = { ...visibility, choices: toggleBranch(refs[0], visibility) };
    visibility = { ...visibility, choices: toggleBranch(refs[1], visibility) };

    expect(visibility.choices).toEqual({
      'refs/heads/topic': false,
      'refs/remotes/origin/topic': true,
    });
    expect(shownRefs(visibility)).toEqual(['refs/remotes/origin/topic']);
  });

  it('ignores a toggle on a locked branch', () => {
    const refs = [ref('local', 'topic', true)];
    const visibility = input(refs);

    expect(toggleBranch(refs[0], visibility)).toBe(visibility.choices);
  });
});
