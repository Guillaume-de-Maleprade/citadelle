import { TestBed } from '@angular/core/testing';

import { Commit } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';

const ROOT = 'C:/code/citadelle';
const commit = (n: number): Commit => ({
  sha: `${n}`.padStart(40, '0'),
  subject: `commit ${n}`,
  authorName: 'Ada',
  authorTime: n,
  parents: [],
  refs: [],
  head: false,
  files: 0,
});

/** The All branches choice is kept per repo; viewing one branch is not (#135). */
describe('All branches, kept per repo', () => {
  let mock: MockCommands;
  let store: RepoStore;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set(ROOT, { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` });
    mock.history = [commit(1), commit(0)];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
    await store.start();
  });

  it('saves the choice for the repo', async () => {
    await store.openPath(ROOT);
    await store.setAllBranches(true);
    expect(mock.allBranches).toEqual(new Set([ROOT]));
    await store.setAllBranches(false);
    expect(mock.allBranches).toEqual(new Set());
  });

  it('opens the repo on all branches when that was saved', async () => {
    mock.allBranches.add(ROOT);
    await store.openPath(ROOT);

    expect(store.scope()).toEqual({ kind: 'all' });
    expect(mock.calls.filter((call) => call.startsWith('historyPage'))).toEqual([
      'historyPage all 0',
      'historyPage all 0',
    ]);
  });

  it('returns from a viewed branch to the saved choice, and never saves the branch', async () => {
    await store.openPath(ROOT);
    await store.setAllBranches(true);
    await store.viewBranch('refs/heads/topic', commit(0).sha);
    expect(store.scope()).toEqual({ kind: 'branch', name: 'refs/heads/topic' });
    expect(mock.allBranches).toEqual(new Set([ROOT]));

    await store.showDefaultScope();
    expect(store.scope()).toEqual({ kind: 'all' });
  });
});
