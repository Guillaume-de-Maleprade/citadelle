import { TestBed } from '@angular/core/testing';

import { RunEnded } from '../commands/commands';
import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { WORKING_DIR, click } from '../history-list/history-selection';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { CommitBoxStore, EMPTY_MESSAGE, NOTHING_STAGED } from './commit-box-store';
import { CommitText, subjectOverflow } from './commit-text';

const APP = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };
const LIB = { root: 'C:/code/lib', gitDir: 'C:/code/lib/.git', commonDir: 'C:/code/lib/.git' };
const DRAFT = placedAction({
  id: 'draft',
  label: 'Draft',
  command: 'claude -p draft',
  resolved: 'claude -p draft',
  places: ['commit-box'],
  output: 'message',
  icon: 'sparkles',
});

function ended(runId: number, changes: Partial<RunEnded> = {}): RunEnded {
  return {
    runId,
    outcome: { kind: 'exited', code: 0 },
    durationMs: 10,
    stderrTail: [],
    hint: null,
    indexLockLeft: false,
    message: null,
    ...changes,
  };
}

describe('subjectOverflow', () => {
  it('counts the first line only once it runs past 72 characters', () => {
    expect(subjectOverflow('x'.repeat(72) + '\n' + 'y'.repeat(200))).toBeNull();
    expect(subjectOverflow('x'.repeat(73) + '\r\nbody')).toBe(73);
  });
});

describe('CommitBoxStore', () => {
  let mock: MockCommands;
  let repos: RepoStore;
  let runs: RunStore;
  let box: CommitBoxStore;
  let text: CommitText;

  async function open(path: string): Promise<void> {
    mock.pickedFolder = path;
    await repos.openPath(mock.pickedFolder!);
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    mock = new MockCommands();
    mock.repos.set(APP.root, APP);
    mock.repos.set(LIB.root, LIB);
    mock.counts = { unstaged: 0, staged: 1 };
    mock.commitBox = [DRAFT];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    runs = TestBed.inject(RunStore);
    box = TestBed.inject(CommitBoxStore);
    text = TestBed.inject(CommitText);
    await repos.start();
    await open(APP.root);
    await runs.start();
    await box.refreshActions();
    mock.calls = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('greys Commit out while the box is empty or nothing is staged', async () => {
    expect(box.commitReason()).toBe(EMPTY_MESSAGE);
    text.set('   \n ');
    expect(box.commitReason()).toBe(EMPTY_MESSAGE);

    text.set('Fix the parser');
    expect(box.commitReason()).toBeNull();

    mock.counts = { unstaged: 2, staged: 0 };
    await repos.refreshCounts();
    expect(box.commitReason()).toBe(NOTHING_STAGED);

    await box.commit();
    expect(mock.calls).not.toContain('commit');
  });

  it('greys Commit and every commit-box action out while a run goes', async () => {
    text.set('Fix the parser');
    await runs.run(placedAction());

    expect(box.commitReason()).toBe('Fetch is running');
    expect(box.reason(DRAFT)).toBe('Fetch is running');
  });

  it('greys the commit-box actions out with "Nothing staged" while the Staged zone is empty', async () => {
    expect(box.actions()).toEqual([DRAFT]);
    expect(box.reason(DRAFT)).toBeNull();

    mock.counts = { unstaged: 1, staged: 0 };
    await repos.refreshCounts();

    expect(box.reason(DRAFT)).toBe(NOTHING_STAGED);
  });

  it('commits the box text as written, then clears it and refreshes the history', async () => {
    text.set('Fix the parser\n\nIt dropped the last line.');

    await box.commit();

    expect(mock.commits).toEqual(['Fix the parser\n\nIt dropped the last line.']);
    expect(text.text()).toBe('');
    expect(mock.calls).toContain('historyPage head 0');
    expect(mock.calls).toContain('workingDirChanges');
    expect(repos.selection().rows.has(WORKING_DIR)).toBe(true);
  });

  it('keeps the text and shows git output as a sticky toast when the commit fails', async () => {
    text.set('Fix the parser');
    mock.commitError = 'error: pre-commit hook failed\nlint: 3 problems';

    await box.commit();

    expect(text.text()).toBe('Fix the parser');
    const toast = runs.toasts()[0];
    expect(toast).toMatchObject({
      kind: 'failure',
      title: 'Commit failed',
      stderrTail: ['error: pre-commit hook failed', 'lint: 3 problems'],
    });
    expect(runs.log()[0].label).toBe('Commit');
  });

  it('keeps the text per repo for the session, untouched by refreshes', async () => {
    text.set('App message');
    await open(LIB.root);
    expect(text.text()).toBe('');
    text.set('Lib message');

    await open(APP.root);
    await repos.refresh();

    expect(text.text()).toBe('App message');
    await open(LIB.root);
    expect(text.text()).toBe('Lib message');
  });

  describe('an output = "message" action', () => {
    it('replaces the whole text with its trimmed stdout, without a success toast', async () => {
      text.set('wip');

      await runs.run(DRAFT);
      expect(text.filling()).toMatchObject({ label: 'Draft' });
      text.set('typed while running');
      expect(text.text()).toBe('wip');

      mock.emitRunEnded(ended(1, { message: '\n  Add the commit box\n\nBody.  \n' }));

      expect(text.filling()).toBeNull();
      expect(text.text()).toBe('Add the commit box\n\nBody.');
      expect(runs.toasts()).toEqual([]);
    });

    it('lets Ctrl+Z bring back the text it replaced, until the user edits it', async () => {
      text.set('wip');
      await runs.run(DRAFT);
      mock.emitRunEnded(ended(1, { message: 'Drafted' }));

      expect(text.undo()).toBe(true);
      expect(text.text()).toBe('wip');
      expect(text.undo()).toBe(false);

      await runs.run(DRAFT);
      mock.emitRunEnded(ended(2, { message: 'Drafted again' }));
      text.set('Drafted again, edited');
      expect(text.undo()).toBe(false);
    });

    it('leaves the box untouched on a failure, a timeout or a cancel', async () => {
      text.set('wip');
      const outcomes: RunEnded['outcome'][] = [
        { kind: 'exited', code: 1 },
        { kind: 'timedOut', seconds: 60 },
        { kind: 'cancelled' },
      ];
      for (const [index, outcome] of outcomes.entries()) {
        await runs.run(DRAFT);
        mock.emitRunEnded(ended(index + 1, { outcome, message: 'half a message' }));
      }

      expect(text.text()).toBe('wip');
      expect(runs.toasts().map((t) => t.kind)).toEqual(['failure', 'failure', 'success']);
    });

    it('leaves the box untouched with a sticky toast when it prints nothing', async () => {
      text.set('wip');
      await runs.run(DRAFT);

      mock.emitRunEnded(ended(1, { message: ' \n\n' }));

      expect(text.text()).toBe('wip');
      expect(runs.toasts()).toMatchObject([{ kind: 'failure', title: 'Draft returned no text' }]);
    });

    it('selects the working-directory row when started from elsewhere', async () => {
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
      await repos.select(click(0));

      await runs.run(DRAFT);

      expect(repos.selection().rows.has(WORKING_DIR)).toBe(true);
    });

    it('fills the box of the repo it started on, even after a repo switch', async () => {
      text.set('app wip');
      await runs.run(DRAFT);
      await open(LIB.root);
      expect(text.filling()).toBeNull();

      mock.emitRunEnded(ended(1, { message: 'App draft' }));

      expect(text.text()).toBe('');
      await open(APP.root);
      expect(text.text()).toBe('App draft');
    });

    it('frees the box when it fails to start', async () => {
      text.set('wip');
      mock.startError = 'No action "draft"';

      await runs.run(DRAFT);

      expect(text.filling()).toBeNull();
      expect(text.text()).toBe('wip');
    });
  });
});
