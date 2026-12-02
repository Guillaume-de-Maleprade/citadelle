import { TestBed } from '@angular/core/testing';

import { ConflictedFile, Operation, RunEnded } from '../commands/commands';
import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { CommitText } from '../commit-box/commit-text';
import { QUIET_MS } from '../refresh/refresh-scheduler';
import { NO_CHANGES } from '../refresh/repo-changes';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { ZonesStore } from '../zones/zones-store';
import { OperationStore } from './operation-store';

const ROOT = 'C:/code/app';
const REPO = { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` };

const REBASE: Operation = {
  kind: 'rebase',
  branch: 'feature',
  onto: 'main',
  commit: null,
  step: { current: 1, total: 3 },
  canSkip: true,
  message: 'feat1',
  stoppedAt: { sha: 'a1b2c3d', subject: 'feat1' },
};

const conflicted = (path: string, conflicts = 1): ConflictedFile => ({
  status: 'M',
  path,
  oldPath: null,
  added: 5,
  removed: 0,
  binary: null,
  hunks: [],
  conflicts,
});

function ended(runId: number): RunEnded {
  return {
    runId,
    outcome: { kind: 'exited', code: 0 },
    durationMs: 5,
    stderrTail: [],
    hint: null,
    indexLockLeft: false,
    message: null,
  };
}

describe('OperationStore', () => {
  let mock: MockCommands;
  let repos: RepoStore;
  let runs: RunStore;
  let zones: ZonesStore;
  let text: CommitText;
  let operation: OperationStore;

  /** The watcher sees an operation marker change; the debounce passes. */
  async function markerChanged(): Promise<void> {
    mock.emitRepoChanged({ root: ROOT, changes: { ...NO_CHANGES, operation: true } });
    await vi.advanceTimersByTimeAsync(QUIET_MS);
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    mock = new MockCommands();
    mock.repos.set(ROOT, REPO);
    mock.pickedFolder = ROOT;
    mock.operationInProgress = REBASE;
    mock.changes = { unstaged: [], staged: [], conflicted: [conflicted('f')] };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    runs = TestBed.inject(RunStore);
    zones = TestBed.inject(ZonesStore);
    text = TestBed.inject(CommitText);
    operation = TestBed.inject(OperationStore);
    await TestBed.inject(ViewSync).start();
    await runs.start();
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    mock.calls = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the operation in progress when a repo opens', () => {
    expect(operation.operation()).toEqual(REBASE);
  });

  it('keeps the operation when a refresh reads an identical one', async () => {
    const before = operation.operation();
    mock.operationInProgress = structuredClone(REBASE);

    await markerChanged();

    expect(mock.calls).toContain('operation');
    expect(operation.operation()).toBe(before);
  });

  it('follows the operation markers', async () => {
    mock.operationInProgress = null;

    await markerChanged();

    expect(mock.calls).toContain('operation');
    expect(operation.operation()).toBeNull();
  });

  it('drops an older operation read after a newer refresh finishes', async () => {
    let finish!: (op: Operation | null) => void;
    vi.spyOn(mock, 'operation').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    repos.views.switchTo(ROOT, null);
    mock.operationInProgress = null;
    TestBed.inject(ViewSync).refreshAll();
    await vi.advanceTimersByTimeAsync(0);
    expect(operation.operation()).toBeNull();

    finish(REBASE);
    await vi.advanceTimersByTimeAsync(0);
    expect(operation.operation()).toBeNull();
  });

  it('greys Continue out while conflicted files remain', async () => {
    expect(operation.continueReason()).toBe('Resolve 1 conflicted file first');

    await operation.request('continue');

    expect(mock.calls.filter((c) => c.startsWith('startOperationRun'))).toEqual([]);
  });

  it('waits for the conflicted files to be read before enabling Continue', async () => {
    zones.changes.set(null);
    expect(operation.continueReason()).toBe('Reading conflicted files');
    await operation.request('continue');
    expect(runs.active()).toBeNull();
  });

  it('runs Continue with the commit box text, as a run in the Run log', async () => {
    mock.changes = { unstaged: [], staged: [], conflicted: [] };
    await zones.load();
    text.set('feat1, resolved');
    expect(operation.continueReason()).toBeNull();

    await operation.request('continue');

    expect(mock.calls).toContain('startOperationRun 1 continue');
    expect(mock.operationMessages).toEqual(['feat1, resolved']);
    expect(runs.active()?.label).toBe('Continue rebase');
    expect(runs.log()[0].label).toBe('Continue rebase');
  });

  it('refreshes when its run ends, so the banner goes once the rebase is done', async () => {
    await operation.request('abort');
    await operation.request('abort');
    expect(mock.calls).toContain('startOperationRun 1 abort');
    mock.operationInProgress = null;

    mock.emitRunEnded(ended(1));
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    expect(operation.operation()).toBeNull();
    expect(runs.toasts().map((t) => (t.kind === 'success' ? t.text : ''))).toEqual([
      'Abort rebase done',
    ]);
  });

  it('greys every step out while another run goes', async () => {
    await operation.request('skip');
    await operation.request('skip');
    mock.calls = [];

    await operation.request('abort');
    await operation.request('abort');

    expect(operation.stepReason()).toBe('Skip commit is running');
    expect(mock.calls).toEqual([]);
  });

  it('requires two clicks to abort, and Esc disarms the first click', async () => {
    await operation.request('abort');
    expect(runs.active()).toBeNull();
    expect(operation.armed()).toBe('abort');
    operation.disarm();
    await operation.request('abort');
    expect(runs.active()).toBeNull();
    await operation.request('abort');
    expect(runs.active()?.label).toBe('Abort rebase');
  });

  it('expires Skip confirmation after three seconds', async () => {
    await operation.request('skip');
    await vi.advanceTimersByTimeAsync(3000);
    expect(operation.armed()).toBeNull();
    await operation.request('skip');
    expect(runs.active()).toBeNull();
  });

  it('switching between Abort and Skip always requires a new second click', async () => {
    await operation.request('abort');
    await operation.request('skip');
    expect(operation.armed()).toBe('skip');
    await operation.request('abort');
    expect(operation.armed()).toBe('abort');
    expect(runs.active()).toBeNull();
    await operation.request('abort');
    expect(runs.active()?.label).toBe('Abort rebase');
    expect(operation.armed()).toBeNull();
  });

  it('clears confirmation timers on teardown', async () => {
    await operation.request('skip');
    TestBed.resetTestingModule();
    expect(operation.armed()).toBeNull();
  });

  it('disarms Abort when another run starts before the second click', async () => {
    await operation.request('abort');
    await runs.run(placedAction());
    TestBed.tick();
    expect(operation.armed()).toBeNull();
    mock.emitRunEnded(ended(1));
    await operation.request('abort');
    expect(runs.active()).toBeNull();
  });

  it('fills the commit box from MERGE_MSG and marks the untouched pre-fill', () => {
    expect(text.text()).toBe('feat1');
    expect(text.prefilled()).toBe(true);

    text.set('feat1, edited');

    expect(text.prefilled()).toBe(false);
  });

  it('keeps an edited box on other refreshes, and refills it when the message file changes', async () => {
    text.set('my words');

    await markerChanged();
    expect(text.text()).toBe('my words');

    mock.operationInProgress = { ...REBASE, message: 'feat2', step: { current: 2, total: 3 } };
    await markerChanged();
    expect(text.text()).toBe('feat2');
    expect(text.prefilled()).toBe(true);
  });

  it('fills the box again for the next operation once one ends', async () => {
    mock.operationInProgress = null;
    await markerChanged();
    text.set('');
    mock.operationInProgress = REBASE;

    await markerChanged();

    expect(text.text()).toBe('feat1');
  });
});

describe('ZonesStore conflicted files', () => {
  let mock: MockCommands;
  let runs: RunStore;
  let zones: ZonesStore;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set(ROOT, REPO);
    mock.pickedFolder = ROOT;
    mock.operationInProgress = REBASE;
    mock.changes = { unstaged: [], staged: [], conflicted: [conflicted('f', 0)] };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    runs = TestBed.inject(RunStore);
    zones = TestBed.inject(ZonesStore);
    TestBed.inject(OperationStore);
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    TestBed.tick();
    await zones.load();
    mock.calls = [];
  });

  it('marks a file resolved and says Continue is ready when it was the last one', async () => {
    mock.changes = { unstaged: [], staged: [], conflicted: [] };

    await zones.markResolved('f');

    expect(mock.calls).toEqual(['markResolved f', 'workingDirChanges', 'workingDirCounts']);
    expect(runs.toasts().map((t) => (t.kind === 'success' ? t.text : t.kind))).toEqual([
      'Continue is ready',
    ]);
  });

  it('shows a refused Mark resolved as a sticky toast naming the marker line', async () => {
    mock.markResolvedError = 'f still has conflict markers (line 2)';

    await zones.markResolved('f');

    const toast = runs.toasts()[0];
    expect(toast.kind).toBe('failure');
    if (toast.kind !== 'failure') return;
    expect(toast.title).toBe('Mark resolved failed');
    expect(toast.stderrTail).toEqual(['f still has conflict markers (line 2)']);
  });

  it('opens a conflicted file in its default app', async () => {
    await zones.openFile('f');
    expect(mock.calls).toEqual(['openFile f']);
  });
});
