import { TestBed } from '@angular/core/testing';

import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import {
  CANCEL_ARMED_MS,
  RUN_LINES,
  RUN_LOG_SIZE,
  RunStore,
  SUCCESS_TOAST_MS,
  buttonTooltip,
  outcomeText,
  tooltip,
} from './run-store';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };
const FETCH = placedAction();
const PUSH = placedAction({
  id: 'push',
  label: 'Push',
  command: 'git push -u origin ${head}',
  resolved: "git push -u origin 'main'",
});

describe('RunStore', () => {
  let mock: MockCommands;
  let store: RunStore;
  let repos: RepoStore;

  beforeEach(async () => {
    vi.useFakeTimers();
    mock = new MockCommands();
    mock.repos.set('C:/code/app', REPO);
    mock.pickedFolder = 'C:/code/app';
    mock.toolbar = [FETCH, PUSH];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    store = TestBed.inject(RunStore);
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    await store.start();
    await store.refreshToolbar();
    mock.calls = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the placed toolbar actions when they read again identical', async () => {
    const before = store.toolbar();
    mock.toolbar = structuredClone(mock.toolbar);

    await store.refreshToolbar();

    expect(store.toolbar()).toBe(before);
  });

  it('lists the toolbar actions for the current selection', async () => {
    mock.history = [
      {
        sha: 'abc',
        subject: 's',
        authorName: 'a',
        authorTime: 0,
        parents: [],
        refs: [],
        head: false,
        files: 0,
      },
    ];
    await repos.refresh();
    await repos.select({ anchor: 0, cursor: 0, rows: new Set([0]) });
    mock.calls = [];

    await store.refreshToolbar();

    expect(mock.calls).toEqual(['placeActions toolbar abc']);
    expect(store.toolbar().map((a) => a.id)).toEqual(['fetch', 'push']);
  });

  it('disarms Cancel on teardown', async () => {
    await store.run(FETCH);
    store.cancel();
    expect(store.cancelArmed()).toBe(true);
    TestBed.resetTestingModule();
    expect(store.cancelArmed()).toBe(false);
  });

  it('runs one action at a time and greys out the others with the running label', async () => {
    await store.run(FETCH);

    expect(mock.calls).toEqual(['startRun 1 fetch']);
    expect(store.active()?.label).toBe('Fetch');
    expect(store.reason(PUSH)).toBe('Fetch is running');

    await store.run(PUSH);
    expect(mock.calls).toEqual(['startRun 1 fetch']);
  });

  it('never starts a greyed-out action', async () => {
    await store.run(placedAction({ greyed: 'Needs ${sha}', resolved: null }));

    expect(mock.calls).toEqual([]);
    expect(store.active()).toBeNull();
  });

  it('ends a successful run with a short toast and a refresh', async () => {
    await store.run(FETCH);

    mock.emitRunEnded({
      runId: 1,
      outcome: { kind: 'exited', code: 0 },
      durationMs: 1200,
      stderrTail: [],
      hint: null,
      indexLockLeft: false,
      message: null,
    });
    // The refresh first moves the fingerprint baseline, then reads.
    await vi.advanceTimersByTimeAsync(0);

    expect(store.active()).toBeNull();
    expect(store.toasts()).toEqual([{ id: 1, kind: 'success', text: 'Fetch done' }]);
    expect(store.logOpen()).toBe(false);
    expect(mock.calls).toContain('workingDirCounts');
    expect(mock.calls).toContain('placeActions toolbar nothing');

    vi.advanceTimersByTime(SUCCESS_TOAST_MS);
    expect(store.toasts()).toEqual([]);
  });

  it('keeps a failed run as a sticky toast with its exit code, stderr tail and hint', async () => {
    await store.run(PUSH);
    const hint = {
      kind: 'ssh' as const,
      text: 'SSH sign-in to github.com needs input or a key: run the command once in a terminal',
    };

    mock.emitRunEnded({
      runId: 1,
      outcome: { kind: 'exited', code: 128 },
      durationMs: 800,
      stderrTail: [
        'Permission denied (publickey).',
        'fatal: Could not read from remote repository.',
      ],
      hint,
      indexLockLeft: false,
      message: null,
    });
    vi.advanceTimersByTime(60_000);

    expect(store.toasts()).toEqual([
      {
        id: 1,
        kind: 'failure',
        runId: 1,
        title: 'Push failed',
        detail: 'exit code 128',
        stderrTail: [
          'Permission denied (publickey).',
          'fatal: Could not read from remote repository.',
        ],
        hint,
        command: "git push -u origin 'main'",
      },
    ]);
    expect(store.log()[0].end?.hint).toEqual(hint);
    expect(store.logOpen()).toBe(false);
  });

  it('reports a timeout as a failure', async () => {
    await store.run(FETCH);

    mock.emitRunEnded({
      runId: 1,
      outcome: { kind: 'timedOut', seconds: 30 },
      durationMs: 30_000,
      stderrTail: [],
      hint: null,
      indexLockLeft: false,
      message: null,
    });

    const toast = store.toasts()[0];
    expect(toast.kind === 'failure' && toast.detail).toBe('timed out after 30 s');
  });

  it('ends a detached run with a short started toast and no exit code', async () => {
    await store.run(FETCH);

    mock.emitRunEnded({
      runId: 1,
      outcome: { kind: 'started' },
      durationMs: 40,
      stderrTail: [],
      hint: null,
      indexLockLeft: false,
      message: null,
    });

    expect(store.active()).toBeNull();
    expect(store.toasts()).toEqual([{ id: 1, kind: 'success', text: 'Fetch started' }]);
    expect(outcomeText(store.log()[0].end!.outcome)).toBe('started');
    vi.advanceTimersByTime(SUCCESS_TOAST_MS);
    expect(store.toasts()).toEqual([]);
  });

  it('shows a run that cannot start as a failure and frees the toolbar', async () => {
    mock.startError = "Could not find Git for Windows' sh.exe";

    await store.run(FETCH);

    expect(store.active()).toBeNull();
    expect(store.toasts()[0]).toMatchObject({ kind: 'failure', title: 'Fetch failed' });
    expect(store.log()[0].end?.outcome).toEqual({ kind: 'notStarted', message: mock.startError });
  });

  it('cancels on the second click only, within 3 s', async () => {
    await store.run(FETCH);

    store.cancel();
    expect(store.cancelArmed()).toBe(true);
    expect(mock.calls).not.toContain('cancelRun');

    vi.advanceTimersByTime(CANCEL_ARMED_MS);
    expect(store.cancelArmed()).toBe(false);

    store.cancel();
    store.cancel();
    expect(mock.calls).toContain('cancelRun C:/code/app');
    expect(store.cancelArmed()).toBe(false);
  });

  it('offers Remove lock when a cancelled run left index.lock', async () => {
    await store.run(FETCH);

    mock.emitRunEnded({
      runId: 1,
      outcome: { kind: 'cancelled' },
      durationMs: 500,
      stderrTail: [],
      hint: null,
      indexLockLeft: true,
      message: null,
    });
    const lock = store.toasts().find((t) => t.kind === 'lock')!;
    expect(lock).toBeDefined();
    expect(store.log()[0].lines.at(-1)?.text).toContain('index.lock');

    await store.removeLock(lock.id);
    expect(mock.calls).toContain('removeIndexLock');
    expect(store.toasts().some((t) => t.kind === 'lock')).toBe(false);
  });

  it('keeps at most 3 toasts, dropping the oldest success first', async () => {
    const end = (runId: number, code: number) =>
      mock.emitRunEnded({
        runId,
        outcome: { kind: 'exited', code },
        durationMs: 1,
        stderrTail: [],
        hint: null,
        indexLockLeft: false,
        message: null,
      });

    await store.run(FETCH);
    end(1, 1); // failure
    await store.run(FETCH);
    end(2, 0); // success
    await store.run(FETCH);
    end(3, 2); // failure
    await store.run(FETCH);
    end(4, 3); // failure

    expect(store.toasts().map((t) => t.kind === 'failure' && t.runId)).toEqual([1, 3, 4]);
  });

  it('streams output into the Run log, newest run first, capped in runs and lines', async () => {
    await store.run(FETCH);
    mock.emitRunOutput({ runId: 1, lines: [{ stream: 'stdout', text: 'one' }] });
    mock.emitRunOutput({
      runId: 1,
      lines: Array.from({ length: RUN_LINES }, (_, i) => ({
        stream: 'stderr' as const,
        text: `line ${i}`,
      })),
    });

    const entry = store.log()[0];
    expect(entry.command).toBe('git fetch --all --prune');
    expect(entry.repo).toBe('C:/code/app');
    expect(entry.lines.length).toBe(RUN_LINES);
    expect(entry.dropped).toBe(1);
    expect(entry.lines[0].text).toBe('line 0');

    for (let i = 0; i < RUN_LOG_SIZE; i++) {
      mock.emitRunEnded({
        runId: store.active()!.runId,
        outcome: { kind: 'exited', code: 0 },
        durationMs: 1,
        stderrTail: [],
        hint: null,
        indexLockLeft: false,
        message: null,
      });
      await store.run(FETCH);
    }
    expect(store.log().length).toBe(RUN_LOG_SIZE);
    expect(store.log()[0].runId).toBe(RUN_LOG_SIZE + 1);
  });

  it('opens the Run log on a given run', async () => {
    await store.run(FETCH);

    store.openLog(1);

    expect(store.logOpen()).toBe(true);
    expect(store.shownRun()?.runId).toBe(1);
  });
});

describe('tooltip', () => {
  it('shows the description, the command it runs, the shortcut and the reason, in that order', () => {
    const action = placedAction({
      description: 'Downloads new commits',
      shortcut: 'ctrl+shift+f',
    });

    expect(tooltip(action, 'Push is running')).toBe(
      'Downloads new commits\nRuns: git fetch --all --prune\nShortcut: ctrl+shift+f\nPush is running',
    );
  });

  it('puts the label first on a button that hides it, not in menus or the palette', () => {
    const action = placedAction({
      label: 'Draft',
      description: 'Write a message',
      icon: 'sparkles',
      layout: 'icon-only',
    });

    expect(buttonTooltip(action, null)).toBe(
      'Draft\nWrite a message\nRuns: git fetch --all --prune',
    );
    expect(tooltip(action, null)).toBe('Write a message\nRuns: git fetch --all --prune');
  });

  it('keeps the usual tooltip on a button that shows its label', () => {
    const action = placedAction({ layout: 'icon-right', description: 'Downloads' });

    expect(buttonTooltip(action, null)).toBe('Downloads\nRuns: git fetch --all --prune');
  });

  it('says a detached action keeps running and is never stopped, after what it runs', () => {
    const action = placedAction({ description: 'Opens VS Code', detach: true });

    expect(tooltip(action, null)).toBe(
      "Opens VS Code\nRuns: git fetch --all --prune\nKeeps running after it starts; Citadelle won't stop it",
    );
  });

  it('leaves out what an action does not have', () => {
    expect(tooltip(placedAction({ resolved: null }), 'Needs ${sha}')).toBe('Needs ${sha}');
  });
});
