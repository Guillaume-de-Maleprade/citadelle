import { TestBed } from '@angular/core/testing';

import { Commit, TreeRef } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { BranchTreeStore, TreeNode } from '../branch-tree/branch-tree-store';
import { RepoStore } from '../repo-store';

const ROOT = 'C:/code/citadelle';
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

/** The history shows one set of refs, resolved from the branch tree (spec §14). */
describe('the history scope, a set of refs', () => {
  let mock: MockCommands;
  let store: RepoStore;
  let tree: BranchTreeStore;
  const pageCalls = () => mock.calls.filter((call) => call.startsWith('historyPage'));
  const node = (name: string): TreeNode => {
    const visit = (nodes: TreeNode[]): TreeNode | undefined =>
      nodes.find((n) => n.ref?.name === name) ?? nodes.map((n) => visit(n.children)).find(Boolean);
    return visit(tree.tree())!;
  };

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set(ROOT, { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` });
    mock.tree = {
      refs: [
        ref('local', 'main'),
        ref('local', 'topic', true),
        ref('remote', 'origin/main'),
        ref('remote', 'origin/topic'),
        ref('tag', 'v1'),
      ],
      stashes: [],
      worktrees: [],
      main: 'refs/heads/main',
    };
    mock.history = [commit('topic'), commit('main'), commit('v1')];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
    tree = TestBed.inject(BranchTreeStore);
    await store.start();
  });

  it('opens on HEAD, main, every local branch and every tag, without remote branches', async () => {
    await store.openPath(ROOT);

    const tips = ['refs/heads/main', 'refs/heads/topic', 'refs/tags/v1'];
    expect(store.scope()).toEqual({ tips });
    expect(new Set(pageCalls())).toEqual(new Set([`historyPage ${tips.join(',')} 0`]));
  });

  it('reads the branch tree once for the tree and the history', async () => {
    await store.openPath(ROOT);

    expect(mock.calls.filter((call) => call === 'branchTree')).toHaveLength(1);
  });

  it('follows a new branch on refresh', async () => {
    await store.openPath(ROOT);
    mock.tree = { ...mock.tree, refs: [...mock.tree.refs, ref('local', 'new')] };

    await store.refresh();

    expect(store.scope().tips).toContain('refs/heads/new');
  });

  it('selects a clicked branch tip that is a loaded row, without reading the history again', async () => {
    await store.openPath(ROOT);
    const scope = store.scope();
    const before = pageCalls().length;

    await tree.select(node('main'));

    expect(store.scope()).toBe(scope);
    expect(pageCalls()).toHaveLength(before);
    expect(store.commits()).toEqual(mock.history);
    expect(store.selectedShas()).toEqual([sha('main')]);
    expect(store.detailsSha()).toBe(sha('main'));
  });

  it('shows the details of a clicked branch tip that is not a row, with no row selected', async () => {
    await store.openPath(ROOT);

    await tree.select(node('origin/topic'));

    expect(store.scope().tips).not.toContain('refs/remotes/origin/topic');
    expect(store.selectedShas()).toEqual([]);
    expect(store.detailsSha()).toBe(sha('origintopic'));
  });
});
