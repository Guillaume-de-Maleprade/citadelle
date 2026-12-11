import { TestBed } from '@angular/core/testing';

import { Commit, ZoneFile } from '../commands/commands';
import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { WORKING_DIR, click } from '../history-list/history-selection';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { ZonesStore } from '../zones/zones-store';
import { QUIET_MS, STUCK_AFTER } from './refresh-scheduler';
import { NO_CHANGES, RepoChanges } from './repo-changes';
import { ViewSync } from './view-sync';

const ROOT = 'C:/code/app';
const REPO = { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` };

const commit = (sha: string): Commit => ({
  sha,
  subject: sha,
  authorName: 'Ada',
  authorTime: 0,
  parents: [],
  refs: [],
  head: false,
  files: 0,
});

const file = (path: string): ZoneFile => ({
  status: 'M',
  path,
  oldPath: null,
  added: 1,
  removed: 0,
  binary: null,
  hunks: [
    {
      header: '@@ -1 +1,2 @@',
      lines: [
        { kind: 'context', oldLine: 1, newLine: 1, text: 'a' },
        { kind: 'added', oldLine: null, newLine: 2, text: 'b' },
      ],
    },
  ],
  untracked: false,
});

describe('ViewSync', () => {
  let mock: MockCommands;
  let sync: ViewSync;
  let repos: RepoStore;
  let zones: ZonesStore;

  const changed = (changes: Partial<RepoChanges>, root = ROOT) =>
    mock.emitRepoChanged({ root, changes: { ...NO_CHANGES, ...changes } });

  beforeEach(async () => {
    vi.useFakeTimers();
    mock = new MockCommands();
    mock.repos.set(ROOT, REPO);
    mock.pickedFolder = ROOT;
    mock.history = [commit('b'), commit('a')];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    zones = TestBed.inject(ZonesStore);
    sync = TestBed.inject(ViewSync);
    await sync.start();
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    await vi.advanceTimersByTimeAsync(0);
    mock.calls = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reloads both zones and the counts for an index change, after the debounce', async () => {
    changed({ index: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
    expect(mock.calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);

    expect(mock.calls.sort()).toEqual(['workingDirChanges', 'workingDirCounts']);
  });

  it('reloads the history, the head and both zones for a ref change', async () => {
    mock.history = [commit('c'), commit('b'), commit('a')];

    changed({ refs: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    expect(mock.calls.sort()).toEqual([
      'branchTree',
      'headState',
      'historyPage head 0',
      'workingDirChanges',
      'workingDirCounts',
    ]);
    expect(repos.commits().map((c) => c.sha)).toEqual(['c', 'b', 'a']);
  });

  it('ignores a batch from the repo it switched away from', async () => {
    changed({ refs: true }, 'C:/code/old');
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    expect(mock.calls).toEqual([]);
  });

  it('refreshes everything at once on F5 or window focus', async () => {
    sync.refreshAll();
    await vi.advanceTimersByTimeAsync(0);

    expect(mock.calls.sort()).toEqual([
      'branchTree',
      'headState',
      'historyPage head 0',
      'workingDirChanges',
      'workingDirCounts',
    ]);
  });

  const fullRefresh = [
    'branchTree',
    'headState',
    'historyPage head 0',
    'workingDirChanges',
    'workingDirCounts',
  ];

  it('skips the focus refresh when the repo is as its last refresh read it', async () => {
    mock.unchanged = true;
    await sync.focused();
    await vi.advanceTimersByTimeAsync(0);

    expect(mock.calls).toEqual(['repoUnchanged']);
  });

  it('refreshes everything on focus when the repo changed or the check failed', async () => {
    mock.unchanged = false;
    await sync.focused();
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.calls.filter((call) => call !== 'repoUnchanged').sort()).toEqual(fullRefresh);

    mock.calls = [];
    mock.unchanged = null;
    await sync.focused();
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.calls.filter((call) => call !== 'repoUnchanged').sort()).toEqual(fullRefresh);
  });

  it('moves the baseline before each refresh reads the views, F5 and watcher alike', async () => {
    mock.refreshing = [];
    sync.refreshAll();
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.refreshing).toEqual([0]);

    mock.calls = [];
    changed({ refs: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(mock.refreshing).toEqual([0, 0]);
    expect(mock.calls.length).toBeGreaterThan(0);
  });

  it('keeps the selected commit by SHA when a new commit lands above it', async () => {
    await repos.select(click(1)); // 'a'
    mock.history = [commit('c'), commit('b'), commit('a')];

    changed({ refs: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    expect(repos.selectedShas()).toEqual(['a']);
  });

  it('falls back to the working-directory row when the selected commit was rewritten', async () => {
    await repos.select(click(0)); // 'b'
    mock.history = [commit('b2'), commit('a')];

    changed({ refs: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    expect(repos.selection()).toEqual(click(WORKING_DIR));
  });

  it('reloads as many history pages as were loaded', async () => {
    mock.history = Array.from({ length: 700 }, (_, i) => commit(`c${i}`));
    await repos.refresh();
    await repos.loadMore();
    expect(repos.commits()).toHaveLength(700);
    mock.calls = [];

    sync.refreshAll();
    await vi.advanceTimersByTimeAsync(0);

    expect(mock.calls.filter((call) => call.startsWith('historyPage'))).toEqual([
      'historyPage head 0',
      'historyPage head 500',
    ]);
    expect(repos.commits()).toHaveLength(700);
  });

  it('shows a sticky message after 3 failed refreshes in a row, and clears it after one works', async () => {
    mock.changesError = 'index.lock: File exists';

    changed({ index: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS * (STUCK_AFTER - 1));
    expect(sync.problem()).toBeNull();
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(sync.problem()).toContain('index.lock: File exists');
    expect(repos.toast()).toBeNull();

    mock.changesError = null;
    changed({ index: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(sync.problem()).toBeNull();
  });

  it('holds a refresh during a gutter drag and applies it on release', async () => {
    zones.changes.set({ unstaged: [file('a.txt')], staged: [], conflicted: [] });
    zones.pressLine('unstaged', file('a.txt'), { hunk: 0, line: 1 }, false);

    changed({ workingTree: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS * 10);
    expect(mock.calls).toEqual([]);

    zones.endDrag();
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.calls).toContain('workingDirChanges');
  });

  it('drops the events of a stage and keeps only its own reload', async () => {
    zones.changes.set({ unstaged: [file('a.txt')], staged: [], conflicted: [] });
    const write = zones.moveFile('unstaged', file('a.txt'));
    changed({ index: true });
    await write;
    mock.calls = [];

    await vi.advanceTimersByTimeAsync(QUIET_MS * 10);

    expect(mock.calls).toEqual([]);
  });

  it('drops the events of a run and refreshes everything once when it ends', async () => {
    mock.toolbar = [placedAction()];
    const runs = TestBed.inject(RunStore);
    await runs.start();
    await runs.run(placedAction());
    changed({ refs: true });
    await vi.advanceTimersByTimeAsync(QUIET_MS * 10);
    expect(mock.calls.filter((call) => !call.startsWith('startRun'))).toEqual([]);

    mock.emitRunEnded({
      runId: 1,
      outcome: { kind: 'exited', code: 0 },
      durationMs: 10,
      stderrTail: [],
      hint: null,
      indexLockLeft: false,
      message: null,
    });
    await vi.advanceTimersByTimeAsync(QUIET_MS * 10);

    const reads = mock.calls.filter(
      (call) => !call.startsWith('startRun') && !call.startsWith('placeActions'),
    );
    expect(reads.sort()).toEqual([
      'branchTree',
      'headState',
      'historyPage head 0',
      'workingDirChanges',
      'workingDirCounts',
    ]);
  });
});
