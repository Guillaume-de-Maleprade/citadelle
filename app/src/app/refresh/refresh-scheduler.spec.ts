import { NO_CHANGES, RepoChanges } from './repo-changes';
import { QUIET_MS, RefreshScheduler, STREAM_CAP_MS, STUCK_AFTER } from './refresh-scheduler';

const INDEX: RepoChanges = { ...NO_CHANGES, index: true };
const REFS: RepoChanges = { ...NO_CHANGES, refs: true };
const TREE: RepoChanges = { ...NO_CHANGES, workingTree: true };

describe('RefreshScheduler', () => {
  let scheduler: RefreshScheduler;
  let applied: RepoChanges[];
  let stuck: number;
  /** When set, the next refresh waits for this to resolve. */
  let gate: Promise<void> | null;
  /** How many of the next refreshes fail. */
  let failing: number;

  beforeEach(() => {
    vi.useFakeTimers();
    applied = [];
    stuck = 0;
    gate = null;
    failing = 0;
    scheduler = new RefreshScheduler();
    scheduler.connect(
      async (changes) => {
        applied.push(changes);
        const wait = gate;
        gate = null;
        if (wait) await wait;
        if (failing > 0) {
          failing--;
          throw 'index.lock exists';
        }
      },
      () => stuck++,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('turns a burst into one refresh after 300 ms of quiet', async () => {
    scheduler.notify(INDEX);
    await vi.advanceTimersByTimeAsync(200);
    scheduler.notify(TREE);
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
    expect(applied).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);

    expect(applied).toEqual([{ ...NO_CHANGES, index: true, workingTree: true }]);
  });

  it('still refreshes about every 2 s under a steady stream', async () => {
    for (let elapsed = 0; elapsed < STREAM_CAP_MS; elapsed += 100) {
      scheduler.notify(TREE);
      await vi.advanceTimersByTimeAsync(100);
    }

    expect(applied).toEqual([TREE]);
  });

  it('queues at most one refresh behind a running one', async () => {
    let finish!: () => void;
    gate = new Promise((resolve) => (finish = resolve));
    scheduler.refreshNow(INDEX);
    scheduler.notify(REFS);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    scheduler.notify(TREE);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(applied).toEqual([INDEX]);

    finish();
    await vi.advanceTimersByTimeAsync(0);

    expect(applied).toEqual([INDEX, { ...NO_CHANGES, refs: true, workingTree: true }]);
  });

  it('holds a refresh while a menu, dialog or drag is open and applies it on close', async () => {
    const release = scheduler.hold();
    scheduler.notify(INDEX);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    scheduler.refreshNow(REFS);
    expect(applied).toEqual([]);

    release();
    release(); // A second release of the same hold changes nothing.
    await vi.advanceTimersByTimeAsync(0);

    expect(applied).toEqual([{ ...NO_CHANGES, index: true, refs: true }]);
  });

  it('waits for every hold to close', async () => {
    const menu = scheduler.hold();
    const drag = scheduler.hold();
    scheduler.refreshNow(INDEX);
    menu();
    await vi.advanceTimersByTimeAsync(0);
    expect(applied).toEqual([]);

    drag();
    await vi.advanceTimersByTimeAsync(0);

    expect(applied).toEqual([INDEX]);
  });

  it('drops the events of a run or app write and refreshes once at its end', async () => {
    const end = scheduler.suspend();
    scheduler.notify(INDEX);
    scheduler.notify(TREE);
    await vi.advanceTimersByTimeAsync(STREAM_CAP_MS);
    expect(applied).toEqual([]);

    end(REFS);
    end(REFS); // Ending twice refreshes once.
    await vi.advanceTimersByTimeAsync(STREAM_CAP_MS);

    expect(applied).toEqual([REFS]);
  });

  it('keeps changes from before a run for its end refresh', async () => {
    scheduler.notify(INDEX);
    const end = scheduler.suspend();
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(applied).toEqual([]);

    end(REFS);
    await vi.advanceTimersByTimeAsync(0);

    expect(applied).toEqual([{ ...NO_CHANGES, index: true, refs: true }]);
  });

  it('ends a run that never started without a refresh', async () => {
    const end = scheduler.suspend();
    end(null);
    scheduler.notify(INDEX);
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    expect(applied).toEqual([INDEX]);
  });

  it('refreshes at once on request, folding in what was pending', async () => {
    scheduler.notify(INDEX);
    scheduler.refreshNow(REFS);
    await vi.advanceTimersByTimeAsync(0);
    expect(applied).toEqual([{ ...NO_CHANGES, index: true, refs: true }]);

    await vi.advanceTimersByTimeAsync(STREAM_CAP_MS);
    expect(applied).toHaveLength(1);
  });

  it('retries a failed read on the next debounce and reports after 3 failures in a row', async () => {
    failing = STUCK_AFTER;
    scheduler.notify(INDEX);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(applied).toHaveLength(1);
    expect(stuck).toBe(0);

    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(applied).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(applied).toEqual([INDEX, INDEX, INDEX]);
    expect(stuck).toBe(1);

    // Reported once; it waits for the next change instead of retrying forever.
    await vi.advanceTimersByTimeAsync(STREAM_CAP_MS);
    expect(applied).toHaveLength(3);
    scheduler.notify(TREE);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(applied.at(-1)).toEqual({ ...NO_CHANGES, index: true, workingTree: true });
  });

  it('counts failures afresh after a refresh succeeds', async () => {
    failing = STUCK_AFTER - 1;
    scheduler.notify(INDEX);
    await vi.advanceTimersByTimeAsync(QUIET_MS * STUCK_AFTER);
    failing = STUCK_AFTER - 1;
    scheduler.notify(INDEX);
    await vi.advanceTimersByTimeAsync(QUIET_MS * STUCK_AFTER);

    expect(stuck).toBe(0);
  });
});
