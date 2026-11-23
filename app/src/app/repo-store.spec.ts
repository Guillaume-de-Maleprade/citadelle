import { TestBed } from '@angular/core/testing';

import { Commit, CommitDetails } from './commands/commands';
import { MockCommands, configView, provideMockCommands } from './commands/mock-commands';
import { ConfigStore } from './config-store';
import { WORKING_DIR, click, toggle } from './history-list/history-selection';
import { RepoStore } from './repo-store';
import { CurrentSelection } from './current-selection';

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

describe('RepoStore', () => {
  let mock: MockCommands;
  let store: RepoStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(RepoStore);
  });

  it('drops current history selection after its commit leaves, preserving a later branch selection', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.recent = [{ path: 'C:/code/citadelle', missing: false }];
    mock.history = [commit(1)];
    await store.start();
    await store.select(click(0));
    const current = TestBed.inject(CurrentSelection);
    expect(current.snapshot()).toEqual({ kind: 'commits', shas: [commit(1).sha] });
    mock.history = [];
    await store.refresh();
    expect(current.snapshot()).toEqual({ kind: 'nothing' });
    current.set({ kind: 'branch', branch: 'feature/x' });
    await store.refresh();
    expect(current.snapshot()).toEqual({ kind: 'branch', branch: 'feature/x' });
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
    expect(mock.calls).toEqual([
      'checkGit',
      'recentRepos',
      'launchPath',
      'pickFolder',
      'openRepo C:/code/citadelle/src',
      'historyPage head 0',
      'workingDirCounts',
      'headState',
      'recentRepos',
    ]);
    expect(store.recent()).toEqual([{ path: 'C:/code/citadelle', missing: false }]);
  });

  describe('at start', () => {
    it('reopens the most recent repo', async () => {
      mock.repos.set('C:/code/citadelle', REPO);
      mock.recent = [
        { path: 'C:/code/citadelle', missing: false },
        { path: 'C:/code/other', missing: false },
      ];
      mock.history = [commit(1)];

      await store.start();

      expect(store.repo()).toEqual(REPO);
      expect(store.commits()).toHaveLength(1);
      expect(mock.calls).not.toContain('pickFolder');
    });

    it('shows the empty state with the recent list when the most recent repo is missing', async () => {
      mock.repos.set('C:/code/other', REPO);
      mock.recent = [
        { path: 'C:/code/gone', missing: true },
        { path: 'C:/code/other', missing: false },
      ];

      await store.start();

      expect(store.repo()).toBeNull();
      expect(mock.calls).not.toContain('openRepo C:/code/gone');
      expect(store.recent().map((r) => r.path)).toEqual(['C:/code/gone', 'C:/code/other']);
    });

    it('stays on the empty state with a toast when the most recent folder is no longer a repo', async () => {
      mock.recent = [{ path: 'C:/code/unrepo', missing: false }];

      await store.start();

      expect(store.repo()).toBeNull();
      expect(store.toast()).toBe('Not a Git repo: C:/code/unrepo');
    });

    it('opens the path the app was started on instead of the most recent repo (spec §28.2)', async () => {
      mock.repos.set('C:/code/citadelle', REPO);
      mock.repos.set('C:\\code\\other', { ...REPO, root: 'C:/code/other' });
      mock.recent = [{ path: 'C:/code/citadelle', missing: false }];
      mock.launch = 'C:\\code\\other';

      await store.start();

      expect(store.repo()?.root).toBe('C:/code/other');
      expect(mock.calls).not.toContain('openRepo C:/code/citadelle');
    });

    it('shows the toast and opens nothing else when the path it was started on is not a repo', async () => {
      mock.repos.set('C:/code/citadelle', REPO);
      mock.recent = [{ path: 'C:/code/citadelle', missing: false }];
      mock.launch = 'C:/code/unrepo';

      await store.start();

      expect(store.repo()).toBeNull();
      expect(store.toast()).toBe('Not a Git repo: C:/code/unrepo');
    });

    it('opens nothing when git is missing', async () => {
      mock.gitCheck = { ok: false, message: 'Git was not found' };
      mock.repos.set('C:/code/citadelle', REPO);
      mock.recent = [{ path: 'C:/code/citadelle', missing: false }];

      await store.start();

      expect(store.repo()).toBeNull();
      expect(mock.calls).toEqual(['checkGit']);
    });
  });

  it('switches to the repo a later `citadelle <path>` forwards (spec §28.2)', async () => {
    mock.repos.set('C:/code/citadelle', REPO);
    mock.repos.set('C:/code/other', { ...REPO, root: 'C:/code/other' });
    mock.recent = [{ path: 'C:/code/citadelle', missing: false }];
    await store.start();
    expect(store.repo()?.root).toBe('C:/code/citadelle');

    mock.emitOpenPath('C:/code/other');
    // The mock answers on microtasks: one macrotask lets the switch finish.
    await new Promise((resolve) => setTimeout(resolve));

    expect(store.repo()?.root).toBe('C:/code/other');
  });

  it('opens a recent repo by its path and moves it to the top of the list', async () => {
    mock.repos.set('C:/code/a', { ...REPO, root: 'C:/code/a' });
    mock.repos.set('C:/code/b', { ...REPO, root: 'C:/code/b' });
    mock.recent = [
      { path: 'C:/code/a', missing: false },
      { path: 'C:/code/b', missing: false },
    ];
    await store.start();

    await store.openPath('C:/code/b');

    expect(store.repoName()).toBe('b');
    expect(store.recent().map((r) => r.path)).toEqual(['C:/code/b', 'C:/code/a']);
  });

  it('removes a missing repo from the recent list', async () => {
    mock.recent = [
      { path: 'C:/code/gone', missing: true },
      { path: 'C:/code/a', missing: false },
    ];
    mock.repos.set('C:/code/a', { ...REPO, root: 'C:/code/a' });
    await store.start();

    await store.forgetRepo('C:/code/gone');

    expect(store.recent().map((r) => r.path)).toEqual(['C:/code/a']);
  });

  it('reads where HEAD points when a repo opens, detached included', async () => {
    mock.pickedFolder = 'C:/code/citadelle';
    mock.repos.set('C:/code/citadelle', REPO);
    mock.head = { kind: 'detached', sha: 'a1b2c3d' };

    await store.start();
    await store.openFolder();

    expect(store.head()).toEqual({ kind: 'detached', sha: 'a1b2c3d' });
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
    expect(mock.calls).toEqual(['checkGit', 'recentRepos', 'launchPath', 'pickFolder']);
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

  describe('with a repo open', () => {
    beforeEach(async () => {
      mock.pickedFolder = 'C:/code/citadelle';
      mock.repos.set('C:/code/citadelle', REPO);
      mock.history = Array.from({ length: 1200 }, (_, i) => commit(i));
      mock.counts = { unstaged: 3, staged: 1 };
      await store.start();
      await store.openFolder();
      mock.calls = [];
    });

    it('shows the working-directory counts, selected', () => {
      expect(store.counts()).toEqual({ unstaged: 3, staged: 1 });
      expect(store.selectedShas()).toEqual([]);
      expect(store.selection().rows).toEqual(new Set([WORKING_DIR]));
    });

    it('loads the next page of the history scope on demand, until a short page', async () => {
      await store.loadMore();
      expect(store.commits()).toHaveLength(1000);
      await store.loadMore();
      expect(store.commits()).toHaveLength(1200);
      expect(store.commits()[1199].subject).toBe('commit 1199');
      await store.loadMore();

      expect(mock.calls).toEqual(['historyPage head 500', 'historyPage head 1000']);
      expect(store.historyComplete()).toBe(true);
    });

    it('asks for one page at a time while scrolling', async () => {
      await Promise.all([store.loadMore(), store.loadMore()]);

      expect(mock.calls).toEqual(['historyPage head 500']);
      expect(store.commits()).toHaveLength(1000);
    });

    it('pages along first parents in topological order with the graph on, and lays the graph out', () => {
      expect(mock.historyOrder).toBe('firstParent');
      expect(store.graph()).toHaveLength(500);
    });

    it('pages in topological order with every merge open once merge collapse is off', async () => {
      const config = TestBed.inject(ConfigStore);
      await config.start();
      mock.emitConfig(
        configView({ settings: { ...configView().settings, collapseMerges: false } }),
      );
      TestBed.tick();
      await vi.waitFor(() => expect(mock.historyOrder).toBe('topo'));
    });

    it('reads the history again in git’s default order, with no graph, once the graph is off', async () => {
      const config = TestBed.inject(ConfigStore);
      await config.start();
      mock.emitConfig(
        configView({
          settings: {
            theme: 'dark',
            aiActions: false,
            timeFormat: 'system',
            graph: false,
            graphWidth: 'per-row',
            collapseMerges: true,
          },
        }),
      );
      TestBed.tick();
      await vi.waitFor(() => expect(mock.historyOrder).toBe('default'));

      expect(mock.calls.filter((call) => call.startsWith('historyPage'))).toEqual([
        'historyPage head 0',
      ]);
      expect(store.graph()).toBeNull();
    });

    it('views all branches, then returns to HEAD', async () => {
      await store.viewAll();
      expect(store.scope()).toEqual({ kind: 'all' });
      expect(mock.calls).toContain('historyPage all 0');

      await store.returnToHead();
      expect(store.scope()).toEqual({ kind: 'head' });
    });

    it('fills the selected shas oldest first', () => {
      store.selection.set(toggle(click(2), 0));

      expect(store.selectedShas()).toEqual([commit(2).sha, commit(0).sha]);
    });

    describe('commit details', () => {
      const detailsOf = (n: number, parents: number[] = []): CommitDetails => ({
        sha: commit(n).sha,
        parents: parents.map((p) => commit(p).sha),
        subject: `commit ${n}`,
        message: `commit ${n}`,
        author: { name: 'Ada', email: 'ada@example.com', time: n },
        committer: { name: 'Ada', email: 'ada@example.com', time: n },
        refs: [],
        files: [],
      });

      it('reads the details of the one selected commit', async () => {
        mock.details.set(commit(3).sha, detailsOf(3));

        await store.select(click(3));

        expect(store.details()).toEqual(detailsOf(3));
        expect(mock.calls).toEqual([`commitDetails ${commit(3).sha}`]);
      });

      it('reads nothing for the working-directory row or several commits', async () => {
        await store.select(toggle(click(1), 2));
        await store.select(click(WORKING_DIR));

        expect(store.details()).toBeNull();
        expect(store.detailsSha()).toBeNull();
        expect(mock.calls).toEqual([]);
      });

      it('reads a commit once: its details never change', async () => {
        mock.details.set(commit(3).sha, detailsOf(3));
        mock.details.set(commit(4).sha, detailsOf(4));

        await store.select(click(3));
        await store.select(click(4));
        await store.select(click(3));

        expect(store.details()?.sha).toBe(commit(3).sha);
        expect(mock.calls).toEqual([
          `commitDetails ${commit(3).sha}`,
          `commitDetails ${commit(4).sha}`,
        ]);
      });

      it('drops a late answer once the selection moved on', async () => {
        mock.details.set(commit(3).sha, detailsOf(3));
        mock.details.set(commit(4).sha, detailsOf(4));

        const first = store.select(click(3));
        await store.select(click(4));
        await first;

        expect(store.details()?.sha).toBe(commit(4).sha);
      });

      it('shows a failed read as a toast', async () => {
        await store.select(click(7));

        expect(store.details()).toBeNull();
        expect(store.toast()).toBe(`Not a commit: ${commit(7).sha}`);
      });

      it('selects a clicked parent, reading history pages until it is loaded', async () => {
        mock.details.set(commit(1100).sha, detailsOf(1100));

        await store.selectSha(commit(1100).sha);

        expect(store.selection().rows).toEqual(new Set([1100]));
        expect(store.details()?.sha).toBe(commit(1100).sha);
        expect(mock.calls).toEqual([
          `hidingMerges head ${commit(1100).sha}`,
          'historyPage head 500',
          'historyPage head 1000',
          `commitDetails ${commit(1100).sha}`,
        ]);
      });

      it('leaves the selection alone for a parent outside the scope', async () => {
        await store.select(click(2));
        mock.calls = [];
        await store.selectSha('f'.repeat(40));

        expect(store.selection().rows).toEqual(new Set([2]));
        expect(mock.calls).toEqual([`hidingMerges head ${'f'.repeat(40)}`]);
      });
    });

    it('a switch to another repo starts again on its working-directory row', async () => {
      store.selection.set(click(4));
      mock.pickedFolder = 'C:/code/other';
      mock.repos.set('C:/code/other', { ...REPO, root: 'C:/code/other' });
      mock.history = [commit(1)];
      mock.counts = { unstaged: 0, staged: 0 };

      await store.openFolder();

      expect(store.commits()).toHaveLength(1);
      expect(store.historyComplete()).toBe(true);
      expect(store.counts()).toEqual({ unstaged: 0, staged: 0 });
      expect(store.selection().rows).toEqual(new Set([WORKING_DIR]));
    });
  });

  it('refreshes the history from its first page and the counts after a run', async () => {
    mock.pickedFolder = 'C:/code/citadelle';
    mock.repos.set('C:/code/citadelle', REPO);
    mock.history = [commit(1)];
    await store.start();
    await store.openFolder();
    mock.history = [commit(2), commit(1)];
    mock.counts = { unstaged: 0, staged: 1 };
    mock.calls = [];

    await store.refresh();

    expect(mock.calls).toEqual(['historyPage head 0', 'workingDirCounts']);
    expect(store.commits().map((c) => c.subject)).toEqual(['commit 2', 'commit 1']);
    expect(store.counts()).toEqual({ unstaged: 0, staged: 1 });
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

  describe('merge collapse', () => {
    /** A commit with a readable SHA, so rows read as their names. */
    const named = (sha: string, parents: string[] = []): Commit => ({
      ...commit(0),
      sha,
      subject: sha,
      parents,
    });
    const shas = () => store.commits().map((c) => c.sha);
    // main: A, B, MF (merges f: F1, MS, F2), C; MS merges s: S1.
    const F1 = named('F1', ['A']);
    const S1 = named('S1', ['F1']);
    const MS = named('MS', ['F1', 'S1']);
    const F2 = named('F2', ['MS']);
    const MF = named('MF', ['B', 'F2']);
    const pages = [named('C', ['MF']), MF, named('B', ['A']), named('A')];

    beforeEach(async () => {
      mock.pickedFolder = 'C:/code/citadelle';
      mock.repos.set('C:/code/citadelle', REPO);
      mock.history = pages;
      mock.sides.set('MF', [{ commits: [F2, MS, F1], meets: 'A' }]);
      mock.sides.set('MS', [{ commits: [S1], meets: 'F1' }]);
      await store.start();
      await store.openFolder();
      mock.calls = [];
    });

    it('shows every merge collapsed, its dot marked so', () => {
      expect(shas()).toEqual(['C', 'MF', 'B', 'A']);
      expect(store.graph()![1]).toMatchObject({ merge: true, collapse: 'collapsed' });
    });

    it('expands a merge one level, reading its sides once, and collapses it again', async () => {
      await store.setMergeOpen('MF', true);
      expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'F1', 'B', 'A']);
      expect(store.graph()!.map((row) => row.collapse ?? '')).toEqual([
        '',
        'expanded',
        '',
        'collapsed',
        '',
        '',
        '',
      ]);

      await store.setMergeOpen('MF', false);
      expect(shas()).toEqual(['C', 'MF', 'B', 'A']);
      await store.setMergeOpen('MF', true);
      expect(mock.calls).toEqual(['mergeSides MF']);
    });

    it('collapsing an outer merge hides the inner one it expanded', async () => {
      await store.setMergeOpen('MF', true);
      await store.setMergeOpen('MS', true);
      expect(shas()).toContain('S1');

      await store.setMergeOpen('MF', false);
      await store.setMergeOpen('MF', true);
      expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'F1', 'B', 'A']);
    });

    it('keeps the selected commit selected as rows come and go above it', async () => {
      await store.select(click(2));
      await store.setMergeOpen('MF', true);
      expect(store.selectedShas()).toEqual(['B']);

      await store.setMergeOpen('MF', false);
      expect(store.selectedShas()).toEqual(['B']);
    });

    it('selects the merge when collapsing it hides the selected commit', async () => {
      await store.setMergeOpen('MF', true);
      await store.select(click(3));
      expect(store.selectedShas()).toEqual(['MS']);

      await store.setMergeOpen('MF', false);
      expect(store.selectedShas()).toEqual(['MF']);
    });

    it('jumps to a hidden commit by expanding the merges hiding it', async () => {
      mock.hiding.set('S1', ['MF', 'MS']);

      await store.selectSha('S1');

      expect(shas()).toEqual(['C', 'MF', 'F2', 'MS', 'S1', 'F1', 'B', 'A']);
      expect(store.selectedShas()).toEqual(['S1']);
    });

    it('shows a hidden tag’s commit in the list, not apart from it', async () => {
      mock.hiding.set('F1', ['MF']);

      await store.showCommit('F1', false);

      expect(store.selectedShas()).toEqual(['F1']);
      expect(store.externalDetailsSha()).toBeNull();
    });

    it('starts collapsed again in a repo opened anew', async () => {
      await store.setMergeOpen('MF', true);
      await store.openPath('C:/code/citadelle');

      expect(shas()).toEqual(['C', 'MF', 'B', 'A']);
    });

    describe('across a page boundary', () => {
      // 500 commits on the first page, the merge last; its side, then the next page, under it.
      const line = Array.from({ length: 499 }, (_, i) =>
        named(`L${i}`, [i === 498 ? 'M' : `L${i + 1}`]),
      );
      const M = named('M', ['N0', 'X']);
      const next = [named('N0', ['N1']), named('N1')];

      beforeEach(async () => {
        mock.history = [...line, M, ...next];
        mock.sides.set('M', [{ commits: [named('X', ['N1'])], meets: 'N1' }]);
        await store.openPath('C:/code/citadelle');
        mock.calls = [];
      });

      it('inserts the side under the page’s last row and reads the next page after it', async () => {
        await store.setMergeOpen('M', true);
        expect(shas().slice(498)).toEqual(['L498', 'M', 'X']);

        await store.loadMore();
        expect(mock.calls).toEqual(['mergeSides M', 'historyPage head 500']);
        expect(shas().slice(498)).toEqual(['L498', 'M', 'X', 'N0', 'N1']);
      });

      it('removes the side when the merge collapses, the next page following the merge', async () => {
        await store.setMergeOpen('M', true);
        await store.loadMore();
        await store.select(click(501));
        expect(store.selectedShas()).toEqual(['N0']);

        await store.setMergeOpen('M', false);
        expect(shas().slice(498)).toEqual(['L498', 'M', 'N0', 'N1']);
        expect(store.selectedShas()).toEqual(['N0']);
      });
    });
  });
});
