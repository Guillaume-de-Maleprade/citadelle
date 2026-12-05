import { TestBed } from '@angular/core/testing';

import { Commit } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { withFileCounts } from './history-pages';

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

describe('withFileCounts', () => {
  it('fills counts in by SHA and keeps the other commits as they are', () => {
    const [a, b] = [commit(1), commit(2)];
    const filled = withFileCounts([a, b], [{ sha: a.sha, files: 4 }]);
    expect(filled[0]).toEqual({ ...a, files: 4 });
    expect(filled[1]).toBe(b);
  });
});

describe('a repo opening', () => {
  let mock: MockCommands;
  let store: RepoStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
  });

  it('shows the first page before its file counts, then fills them in', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = [
      { ...commit(0), files: 3 },
      { ...commit(1), files: 1 },
    ];
    await store.start();
    let fill: (() => void) | null = null;
    const fileCounts = mock.fileCounts.bind(mock);
    mock.fileCounts = (shas) =>
      new Promise((resolve) => (fill = () => void fileCounts(shas).then(resolve)));

    const opening = store.openPath('C:/code/citadelle');
    await vi.waitFor(() => expect(fill).not.toBeNull());

    expect(store.commits().map((c) => c.subject)).toEqual(['commit 0', 'commit 1']);
    expect(store.commits().map((c) => c.files)).toEqual([0, 0]);
    fill!();
    await opening;
    expect(store.commits().map((c) => c.files)).toEqual([3, 1]);
  });

  it('leaves the file counts off, with no toast, when counting fails', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = [{ ...commit(0), files: 3 }];
    mock.fileCountsError = 'git failed';
    await store.start();

    await store.openPath('C:/code/citadelle');

    expect(store.commits().map((c) => c.files)).toEqual([0]);
    expect(store.toast()).toBeNull();
  });
});
