import { TestBed } from '@angular/core/testing';

import { Commit, TreeRef } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { BranchTreeStore, TreeNode } from './branch-tree-store';

const ROOT = 'C:/code/citadelle';
const OTHER = 'C:/code/other';
const sha = (name: string) => name.padEnd(40, '0');
const commit = (name: string): Commit => ({
  sha: sha(name),
  subject: name,
  authorName: 'Ada',
  authorTime: 0,
  parents: [],
  refs: [],
  head: false,
  files: 0,
});
const ref = (kind: TreeRef['kind'], name: string, current = false): TreeRef => ({
  kind,
  name,
  fullName: `refs/${{ local: 'heads', remote: 'remotes', tag: 'tags' }[kind]}/${name}`,
  sha: sha(name.replace(/\W/g, '')),
  current,
  ahead: 0,
  behind: 0,
});

/** Each branch row's eye shows or hides the branch in the history (spec §19.2). */
describe('the branch eye', () => {
  let mock: MockCommands;
  let store: RepoStore;
  let tree: BranchTreeStore;
  const lastPage = () => mock.calls.filter((call) => call.startsWith('historyPage')).at(-1);
  const node = (name: string, section = 'local'): TreeNode => {
    const visit = (nodes: TreeNode[]): TreeNode | undefined =>
      nodes.find((n) => n.ref?.name === name) ?? nodes.map((n) => visit(n.children)).find(Boolean);
    return visit(tree.tree().filter((n) => n.id === section))!;
  };

  beforeEach(async () => {
    mock = new MockCommands();
    for (const root of [ROOT, OTHER])
      mock.repos.set(root, { root, gitDir: `${root}/.git`, commonDir: `${root}/.git` });
    mock.tree = {
      refs: [
        ref('local', 'main'),
        ref('local', 'topic', true),
        ref('local', 'side'),
        ref('remote', 'origin/side'),
      ],
      stashes: [],
      worktrees: [],
      main: 'refs/heads/main',
    };
    mock.history = [commit('topic'), commit('main')];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
    tree = TestBed.inject(BranchTreeStore);
    await store.start();
  });

  it('hides a branch: the choice is saved and the history reads the shown tips again', async () => {
    await store.openPath(ROOT);

    await tree.toggleVisibility(node('side'));

    expect(tree.eye(node('side'))).toEqual({ state: 'off' });
    expect(mock.treeStates.get(ROOT)?.visibilityRules).toEqual({ 'refs/heads/side': false });
    expect(store.scope().tips).toEqual(['refs/heads/main', 'refs/heads/topic']);
    expect(lastPage()).toBe('historyPage refs/heads/main,refs/heads/topic 0');

    await tree.toggleVisibility(node('side'));

    expect(store.scope().tips).toContain('refs/heads/side');
  });

  it('opens each repo with its own saved branch visibility rules', async () => {
    mock.treeStates.set(ROOT, {
      ...mock.treeState,
      visibilityRules: { 'refs/heads/side': false, 'refs/remotes/origin/side': true },
    });

    await store.openPath(ROOT);
    expect(store.scope().tips).toEqual([
      'refs/heads/main',
      'refs/heads/topic',
      'refs/remotes/origin/side',
    ]);

    await store.openPath(OTHER);
    expect(store.scope().tips).toEqual(['refs/heads/main', 'refs/heads/topic', 'refs/heads/side']);
  });

  it('keeps the branch visibility rules on refresh', async () => {
    await store.openPath(ROOT);
    await tree.toggleVisibility(node('side'));

    await store.refresh();

    expect(store.scope().tips).not.toContain('refs/heads/side');
  });

  it('locks HEAD, main and pinned branches, and pinning a hidden branch shows it', async () => {
    await store.openPath(ROOT);
    await tree.toggleVisibility(node('side'));

    tree.togglePin(node('side').ref!);
    await Promise.resolve();

    expect(tree.eye(node('topic'))).toEqual({ state: 'locked', reason: 'head' });
    expect(tree.eye(node('main'))).toEqual({ state: 'locked', reason: 'main' });
    expect(tree.eye(node('side'))).toEqual({ state: 'locked', reason: 'pinned' });
    expect(tree.eye(node('side', 'pinned'))).toEqual({ state: 'locked', reason: 'pinned' });
    await vi.waitFor(() => expect(store.scope().tips).toContain('refs/heads/side'));

    await tree.toggleVisibility(node('topic'));
    expect(mock.treeStates.get(ROOT)?.visibilityRules).toEqual({ 'refs/heads/side': false });
  });

  it('V toggles the selected row while the tree is filtered', async () => {
    await store.openPath(ROOT);
    tree.setQuery('origin');

    expect(tree.key('V')).toBe(true);

    expect(tree.query()).toBe('origin');
    await vi.waitFor(() => expect(store.scope().tips).toContain('refs/remotes/origin/side'));
  });

  const section = (id: string) => tree.tree().find((n) => n.id === id)!;
  const folder = (id: string) => tree.rows().find((row) => row.node.id === id)!.node;

  it('hides a section: the wildcard rule is saved and only locked branches stay', async () => {
    await store.openPath(ROOT);

    await tree.toggleVisibility(section('local'));

    expect(tree.eye(section('local'))).toEqual({ state: 'off' });
    expect(mock.treeStates.get(ROOT)?.visibilityRules).toEqual({ 'refs/heads/*': false });
    expect(store.scope().tips).toEqual(['refs/heads/main', 'refs/heads/topic']);
  });

  it("shows one remote's folder: that remote comes back", async () => {
    mock.tree = { ...mock.tree, refs: [...mock.tree.refs, ref('remote', 'upstream/b')] };
    await store.openPath(ROOT);
    tree.toggle(section('remotes'));

    expect(tree.eye(section('remotes'))).toEqual({ state: 'off' });
    await tree.toggleVisibility(folder('remotes/folder/upstream'));

    expect(mock.treeStates.get(ROOT)?.visibilityRules).toEqual({ 'refs/remotes/upstream/*': true });
    expect(store.scope().tips).toContain('refs/remotes/upstream/b');
    expect(store.scope().tips).not.toContain('refs/remotes/origin/side');
    expect(tree.eye(section('remotes'))).toEqual({ state: 'mixed' });
  });

  it('V toggles the selected folder row', async () => {
    mock.tree = { ...mock.tree, refs: [...mock.tree.refs, ref('local', 'feature/a')] };
    await store.openPath(ROOT);
    tree.active.set('local/folder/feature');

    expect(tree.key('V')).toBe(true);

    await vi.waitFor(() =>
      expect(mock.treeStates.get(ROOT)?.visibilityRules).toEqual({ 'refs/heads/feature/*': false }),
    );
  });

  it('gives the pinned, stash and worktree sections no eye', async () => {
    await store.openPath(ROOT);
    tree.togglePin(node('side').ref!);

    for (const id of ['pinned', 'stashes', 'worktrees']) expect(tree.eye(section(id))).toBeNull();
  });
});
