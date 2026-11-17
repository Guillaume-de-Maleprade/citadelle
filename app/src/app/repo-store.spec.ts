import { TestBed } from '@angular/core/testing';

import { Commit } from './commands/commands';
import { MockCommands, provideMockCommands } from './commands/mock-commands';
import { RepoStore } from './repo-store';

const REPO = { root: 'C:/code/citadelle', gitDir: 'C:/code/citadelle/.git', commonDir: 'C:/code/citadelle/.git' };

function commit(n: number): Commit {
  return { sha: `${n}`.padStart(40, '0'), subject: `commit ${n}`, authorName: 'Ada', authorTime: n, refs: [] };
}

describe('RepoStore', () => {
  let mock: MockCommands;
  let store: RepoStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
  });

  it('opens the picked folder and shows the first page of its history', async () => {
    mock.pickedFolder = 'C:/code/citadelle/src';
    mock.repos.set('C:/code/citadelle/src', REPO);
    mock.history = Array.from({ length: 501 }, (_, i) => commit(i));

    await store.start();
    await store.openFolder();

    expect(store.repo()).toEqual(REPO);
    expect(store.repoName()).toBe('citadelle');
    expect(store.commits()).toHaveLength(500);
    expect(store.commits()[0].subject).toBe('commit 0');
    expect(mock.calls).toEqual(['checkGit', 'pickFolder', 'openRepo C:/code/citadelle/src', 'historyPage head 0']);
  });

  it('shows a toast and keeps the current repo when the folder is not a repo', async () => {
    mock.pickedFolder = 'C:/code/citadelle';
    mock.repos.set('C:/code/citadelle', REPO);
    await store.start();
    await store.openFolder();

    mock.pickedFolder = 'C:/Users/me/Downloads';
    await store.openFolder();

    expect(store.toast()).toBe('Not a Git repo: C:/Users/me/Downloads');
    expect(store.repo()).toEqual(REPO);
  });

  it('does nothing when the picker is cancelled', async () => {
    mock.pickedFolder = null;

    await store.start();
    await store.openFolder();

    expect(store.repo()).toBeNull();
    expect(mock.calls).toEqual(['checkGit', 'pickFolder']);
  });

  it('opens nothing before the git check has answered', async () => {
    mock.pickedFolder = 'C:/code/citadelle';
    mock.repos.set('C:/code/citadelle', REPO);

    await store.openFolder();

    expect(store.repo()).toBeNull();
    expect(mock.calls).toEqual([]);
  });

  it('switches to the new repo even when its history fails to load', async () => {
    mock.pickedFolder = 'C:/code/citadelle';
    mock.repos.set('C:/code/citadelle', REPO);
    mock.historyError = 'fatal: bad object HEAD';

    await store.start();
    await store.openFolder();

    expect(store.repo()).toEqual(REPO);
    expect(store.commits()).toEqual([]);
    expect(store.toast()).toBe('fatal: bad object HEAD');
  });

  it('shows the git message and opens no repo when git is too old', async () => {
    const message = 'Citadelle needs Git 2.40 or newer on PATH. Found: git version 2.39.0';
    mock.gitCheck = { ok: false, message };
    mock.pickedFolder = 'C:/code/citadelle';
    mock.repos.set('C:/code/citadelle', REPO);

    await store.start();
    await store.openFolder();

    expect(store.gitProblem()).toBe(message);
    expect(store.repo()).toBeNull();
    expect(mock.calls).toEqual(['checkGit']);
  });
});
