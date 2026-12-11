import { TreeRef } from '../commands/commands';
import {
  VisibilityInput,
  eyeState,
  folderEye,
  shownRefs,
  toggleBranch,
  toggleFolder,
} from './branch-visibility';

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
  visibilityRules: {},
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
    const visibilityRules = { 'refs/heads/topic': false, 'refs/remotes/origin/topic': true };

    expect(shownRefs(input(refs, { visibilityRules }))).toEqual([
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
    const visibilityRules = {
      'refs/heads/main': false,
      'refs/heads/topic': false,
      'refs/remotes/origin/pinned': false,
    };
    const visibility = input(refs, {
      main: 'refs/heads/main',
      pins: ['refs/remotes/origin/pinned'],
      visibilityRules,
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

    expect(shownRefs(input(refs, { visibilityRules: { 'refs/heads/gone': true } }))).toEqual([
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

    visibility = { ...visibility, visibilityRules: toggleBranch(refs[0], visibility) };
    visibility = { ...visibility, visibilityRules: toggleBranch(refs[1], visibility) };

    expect(visibility.visibilityRules).toEqual({
      'refs/heads/topic': false,
      'refs/remotes/origin/topic': true,
    });
    expect(shownRefs(visibility)).toEqual(['refs/remotes/origin/topic']);
  });

  it('ignores a toggle on a locked branch', () => {
    const refs = [ref('local', 'topic', true)];
    const visibility = input(refs);

    expect(toggleBranch(refs[0], visibility)).toBe(visibility.visibilityRules);
  });

  describe('folder and section rules', () => {
    it('hiding a folder saves a wildcard rule that branches created later follow', () => {
      const refs = [ref('local', 'topic'), ref('local', 'feature/a')];
      let visibility = input(refs);

      visibility = {
        ...visibility,
        visibilityRules: toggleFolder('refs/heads/feature/', visibility),
      };

      expect(visibility.visibilityRules).toEqual({ 'refs/heads/feature/*': false });
      visibility = { ...visibility, refs: [...refs, ref('local', 'feature/new')] };
      expect(shownRefs(visibility)).toEqual(['refs/heads/topic']);
      expect(folderEye('refs/heads/feature/', visibility)).toEqual({ state: 'off' });
    });

    it('follows the deepest folder rule over a shallower one', () => {
      const refs = [ref('local', 'feature/a'), ref('local', 'feature/ui/b'), ref('local', 'c')];
      const visibilityRules = { 'refs/heads/*': false, 'refs/heads/feature/ui/*': true };

      expect(shownRefs(input(refs, { visibilityRules }))).toEqual(['refs/heads/feature/ui/b']);
    });

    it("keeps a branch's own choice over its folder rule: an exception", () => {
      const refs = [ref('local', 'feature/a'), ref('local', 'feature/b')];
      let visibility = input(refs);

      visibility = {
        ...visibility,
        visibilityRules: toggleFolder('refs/heads/feature/', visibility),
      };
      visibility = { ...visibility, visibilityRules: toggleBranch(refs[1], visibility) };

      expect(shownRefs(visibility)).toEqual(['refs/heads/feature/b']);
    });

    it('toggling a folder clears every choice and deeper rule under it, and nothing else', () => {
      const refs = [ref('local', 'feature/a'), ref('local', 'feature/ui/b'), ref('local', 'c')];
      const visibilityRules = {
        'refs/heads/feature/a': true,
        'refs/heads/feature/ui/*': true,
        'refs/heads/feature/ui/b': false,
        'refs/heads/c': false,
        'refs/heads/*': true,
      };

      expect(toggleFolder('refs/heads/feature/', input(refs, { visibilityRules }))).toEqual({
        'refs/heads/c': false,
        'refs/heads/*': true,
        'refs/heads/feature/*': true,
      });
    });

    it('shows a mixed folder; a click shows them all, the next hides them all', () => {
      const refs = [ref('local', 'feature/a'), ref('local', 'feature/b')];
      let visibility = input(refs, { visibilityRules: { 'refs/heads/feature/b': false } });
      const click = () => {
        visibility = {
          ...visibility,
          visibilityRules: toggleFolder('refs/heads/feature/', visibility),
        };
      };

      expect(folderEye('refs/heads/feature/', visibility)).toEqual({ state: 'mixed' });
      expect(folderEye('refs/heads/', visibility)).toEqual({ state: 'mixed' });

      click();
      expect(folderEye('refs/heads/feature/', visibility)).toEqual({ state: 'on' });
      expect(shownRefs(visibility)).toEqual(['refs/heads/feature/a', 'refs/heads/feature/b']);

      click();
      expect(folderEye('refs/heads/feature/', visibility)).toEqual({ state: 'off' });
      expect(shownRefs(visibility)).toEqual([]);
    });

    it('keeps locked branches shown inside a hidden folder, and out of its eye', () => {
      const refs = [
        ref('local', 'feature/head', true),
        ref('local', 'feature/main'),
        ref('local', 'feature/pinned'),
        ref('local', 'feature/free'),
      ];
      const visibility = input(refs, {
        main: 'refs/heads/feature/main',
        pins: ['refs/heads/feature/pinned'],
        visibilityRules: { 'refs/heads/feature/*': false },
      });

      expect(shownRefs(visibility)).toEqual([
        'refs/heads/feature/head',
        'refs/heads/feature/main',
        'refs/heads/feature/pinned',
      ]);
      expect(folderEye('refs/heads/feature/', visibility)).toEqual({ state: 'off' });
    });

    it('gives a folder of locked branches only the eye of its rule', () => {
      const refs = [ref('remote', 'origin/main')];
      const visibility = input(refs, { main: 'refs/remotes/origin/main' });

      expect(folderEye('refs/remotes/origin/', visibility)).toEqual({ state: 'off' });
    });

    it('hides the Remotes section but pinned branches; one remote can come back', () => {
      const refs = [
        ref('remote', 'origin/a'),
        ref('remote', 'origin/pinned'),
        ref('remote', 'upstream/b'),
      ];
      let visibility = input(refs, {
        pins: ['refs/remotes/origin/pinned'],
        visibilityRules: { 'refs/remotes/origin/a': true, 'refs/remotes/upstream/*': true },
      });
      expect(folderEye('refs/remotes/', visibility)).toEqual({ state: 'on' });

      visibility = { ...visibility, visibilityRules: toggleFolder('refs/remotes/', visibility) };
      expect(visibility.visibilityRules).toEqual({ 'refs/remotes/*': false });
      expect(shownRefs(visibility)).toEqual(['refs/remotes/origin/pinned']);

      visibility = {
        ...visibility,
        visibilityRules: toggleFolder('refs/remotes/upstream/', visibility),
      };
      expect(shownRefs(visibility)).toEqual([
        'refs/remotes/origin/pinned',
        'refs/remotes/upstream/b',
      ]);
      expect(folderEye('refs/remotes/', visibility)).toEqual({ state: 'mixed' });
    });

    it('a folder rule does not reach a sibling folder that shares its name start', () => {
      const refs = [ref('local', 'fix/a'), ref('local', 'fixes/b')];
      const visibilityRules = { 'refs/heads/fix/*': false };

      expect(shownRefs(input(refs, { visibilityRules }))).toEqual(['refs/heads/fixes/b']);
    });
  });
});
