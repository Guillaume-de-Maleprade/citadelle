import { TestBed } from '@angular/core/testing';

import { Commit, TreeRef } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { CurrentSelection } from '../current-selection';
import { RepoStore } from '../repo-store';
import { BranchTreeStore, TreeNode } from './branch-tree-store';

const ROOT = 'C:/code/citadelle';
const sha = (name: string) => name.padEnd(40, '0');
const commit = (name: string, parents: string[] = []): Commit => ({
  sha: sha(name),
  subject: name,
  authorName: 'Ada',
  authorTime: 0,
  parents: parents.map(sha),
  refs: [],
  head: false,
  files: 0,
});
const ref = (kind: TreeRef['kind'], name: string, tip: string, current = false): TreeRef => ({
  kind,
  name,
  fullName: `refs/${{ local: 'heads', remote: 'remotes', tag: 'tags' }[kind]}/${name}`,
  sha: sha(tip),
  current,
  ahead: 0,
  behind: 0,
});

/** A branch click ends on its tip, selected in the history (spec §19.3). */
describe('a branch click', () => {
  let mock: MockCommands;
  let store: RepoStore;
  let tree: BranchTreeStore;
  const node = (name: string): TreeNode => {
    const visit = (nodes: TreeNode[]): TreeNode | undefined =>
      nodes.find((n) => n.ref?.name === name) ?? nodes.map((n) => visit(n.children)).find(Boolean);
    return visit(tree.tree())!;
  };

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set(ROOT, { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
    tree = TestBed.inject(BranchTreeStore);
    await store.start();
  });

  it('turns a hidden branch on, saves the choice and selects its tip', async () => {
    mock.tree = {
      refs: [ref('local', 'main', 'B', true), ref('remote', 'origin/fix', 'F')],
      stashes: [],
      worktrees: [],
      main: 'refs/heads/main',
    };
    mock.history = [commit('F', ['B']), commit('B', ['A']), commit('A')];
    await store.openPath(ROOT);
    await tree.refresh();
    expect(tree.eye(node('origin/fix'))).toEqual({ state: 'off' });

    await tree.select(node('origin/fix'));

    expect(tree.eye(node('origin/fix'))).toEqual({ state: 'on' });
    expect(mock.treeStates.get(ROOT)?.visibilityRules).toEqual({ 'refs/remotes/origin/fix': true });
    expect(store.scope().tips).toContain('refs/remotes/origin/fix');
    expect(store.selectedShas()).toEqual([sha('F')]);
    expect(store.externalDetailsSha()).toBeNull();
    expect(store.detailsSha()).toBe(sha('F'));
  });

  it('expands the merge hiding a merged branch’s tip, reading pages until the merge loads', async () => {
    // 500 commits on the first page; the merge of `done` on the second one.
    const line = Array.from({ length: 500 }, (_, i) =>
      commit(`L${i}`, [i === 499 ? 'M' : `L${i + 1}`]),
    );
    mock.history = [...line, commit('M', ['B', 'X']), commit('B')];
    mock.sides.set(sha('M'), [{ commits: [commit('X', ['B'])], meets: sha('B') }]);
    mock.hiding.set(sha('X'), [sha('M')]);
    mock.tree = {
      refs: [ref('local', 'main', 'L0', true), ref('local', 'done', 'X')],
      stashes: [],
      worktrees: [],
      main: 'refs/heads/main',
    };
    await store.openPath(ROOT);
    await tree.refresh();
    expect(store.commits().some((c) => c.sha === sha('M'))).toBe(false);

    await tree.select(node('done'));

    const shas = store.commits().map((c) => c.sha);
    expect(shas.indexOf(sha('X'))).toBe(shas.indexOf(sha('M')) + 1);
    expect(store.selectedShas()).toEqual([sha('X')]);
    expect(store.detailsSha()).toBe(sha('X'));
    expect(TestBed.inject(CurrentSelection).snapshot()).toEqual({ kind: 'branch', branch: 'done' });
  });
});
