import { TestBed } from '@angular/core/testing';

import { Commit } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { CurrentSelection } from '../current-selection';
import { click } from './history-selection';

const REPO = {
  root: 'C:/code/citadelle',
  gitDir: 'C:/code/citadelle/.git',
  commonDir: 'C:/code/citadelle/.git',
};

function commit(n: number): Commit {
  return {
    sha: `${n}`.padStart(40, '0'),
    subject: `commit ${n}`,
    authorName: 'Ada',
    authorTime: n,
    parents: [],
    refs: [],
    head: false,
    files: 0,
  };
}

describe('a repo opening', () => {
  let mock: MockCommands;
  let store: RepoStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
  });

  it('shows the quick first page, then the exact page in its place', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = [
      { ...commit(0), files: 3 },
      { ...commit(1), files: 1 },
    ];
    await store.start();
    let confirm: (() => void) | null = null;
    const historyPage = mock.historyPage.bind(mock);
    mock.historyPage = (scope, order, skip, withoutFiles) =>
      withoutFiles
        ? historyPage(scope, order, skip, withoutFiles)
        : new Promise(
            (resolve) => (confirm = () => void historyPage(scope, order, skip).then(resolve)),
          );

    const opening = store.openPath('C:/code/citadelle');
    await vi.waitFor(() => expect(confirm).not.toBeNull());

    expect(store.commits().map((c) => c.files)).toEqual([0, 0]);
    confirm!();
    await opening;
    expect(store.commits().map((c) => c.files)).toEqual([3, 1]);
  });

  it('loads no next page before the exact first page replaces the quick one', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = Array.from({ length: 501 }, (_, i) => commit(i));
    await store.start();
    let confirm: (() => void) | null = null;
    const historyPage = mock.historyPage.bind(mock);
    mock.historyPage = (scope, order, skip, withoutFiles) =>
      withoutFiles || skip > 0
        ? historyPage(scope, order, skip, withoutFiles)
        : new Promise(
            (resolve) => (confirm = () => void historyPage(scope, order, skip).then(resolve)),
          );

    const opening = store.openPath('C:/code/citadelle');
    await vi.waitFor(() => expect(confirm).not.toBeNull());
    const scrolled = store.loadMore();
    confirm!();
    await Promise.all([opening, scrolled]);

    expect(store.commits()).toHaveLength(500);
    expect(new Set(store.commits().map((c) => c.sha)).size).toBe(500);
  });

  it('keeps the quick first page, with no toast and no next page, when the exact read fails', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = Array.from({ length: 501 }, (_, i) => ({ ...commit(i), files: 3 }));
    await store.start();
    const historyPage = mock.historyPage.bind(mock);
    mock.historyPage = (scope, order, skip, withoutFiles) =>
      withoutFiles || skip > 0
        ? historyPage(scope, order, skip, withoutFiles)
        : Promise.reject('git failed');

    await store.openPath('C:/code/citadelle');
    await store.loadMore();

    expect(store.commits()).toHaveLength(500);
    expect(store.commits()[0].files).toBe(0);
    expect(store.toast()).toBeNull();
  });

  it('drops a selected quick row the exact page lacks, and publishes that', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = [commit(0), commit(1)];
    await store.start();
    let confirm: (() => void) | null = null;
    const historyPage = mock.historyPage.bind(mock);
    mock.historyPage = (scope, order, skip, withoutFiles) =>
      withoutFiles
        ? historyPage(scope, order, skip, withoutFiles).then((page) => [commit(9), ...page])
        : new Promise(
            (resolve) => (confirm = () => void historyPage(scope, order, skip).then(resolve)),
          );

    const opening = store.openPath('C:/code/citadelle');
    await vi.waitFor(() => expect(confirm).not.toBeNull());
    await store.select(click(0));
    expect(store.detailsSha()).toBe(commit(9).sha);
    confirm!();
    await opening;

    expect(store.detailsSha()).toBeNull();
    expect(TestBed.inject(CurrentSelection).value()).toEqual({ kind: 'nothing' });
  });
});
