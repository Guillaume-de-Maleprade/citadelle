import { TestBed } from '@angular/core/testing';

import { Selection } from '../commands/commands';
import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { fieldsOf } from '../editor/editor-fields';
import { ActionStarter } from './action-starter';
import { RunStore } from './run-store';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };
const COMMIT: Selection = { kind: 'commits', shas: ['abc'] };

const REVERT = placedAction({
  id: 'revert',
  label: 'Revert',
  command: 'git revert --no-edit ${sha}',
  places: ['commit'],
  resolved: "git revert --no-edit 'abc'",
});
const BRANCH_HERE = placedAction({
  id: 'branch-here',
  label: 'New branch here',
  command: 'git switch -c ${name} ${sha}',
  places: ['commit'],
  inputs: [{ name: 'name', title: 'Branch name', type: 'text', default: null }],
  resolved: "git switch -c '' 'abc'",
});
const RESET = placedAction({
  id: 'reset-to',
  label: 'Reset current branch here',
  command: 'git reset --${mode} ${sha}',
  places: ['commit'],
  confirm: { kind: 'yes' },
  inputs: [
    {
      name: 'mode',
      title: 'Reset mode',
      type: 'choice',
      options: ['soft', 'mixed', 'hard'],
      default: 'mixed',
    },
    { name: 'keep', title: 'Keep', type: 'checkbox', value: '--keep', default: true },
  ],
  resolved: "git reset --'mixed' 'abc'",
});
const DISCARD_ALL = placedAction({
  id: 'discard-all',
  label: 'Discard all changes',
  command: 'git reset --hard && git clean -fd',
  places: ['working'],
  confirm: { kind: 'message', message: 'Every change is lost.' },
  resolved: 'git reset --hard && git clean -fd',
});

describe('ActionStarter', () => {
  let mock: MockCommands;
  let starter: ActionStarter;
  let runs: RunStore;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/code/app', REPO);
    mock.pickedFolder = 'C:/code/app';
    mock.placed = { commit: [REVERT, BRANCH_HERE, RESET], working: [DISCARD_ALL] };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    runs = TestBed.inject(RunStore);
    starter = TestBed.inject(ActionStarter);
    mock.calls = [];
  });

  it('starts an action without inputs or confirm at once, for its place and selection', async () => {
    await starter.request('commit', REVERT, COMMIT);

    expect(starter.dialog()).toBeNull();
    expect(mock.started).toEqual([
      { place: 'commit', id: 'revert', selection: COMMIT, values: {} },
    ]);
    expect(runs.active()?.label).toBe('Revert');
  });

  it("runs the editor's draft through the same dialogs and reports its run id", async () => {
    const draft = { fields: fieldsOf(RESET), toRepo: false };
    const runIds: number[] = [];

    await starter.request(null, RESET, COMMIT, {
      test: { draft, onRun: (runId) => runIds.push(runId) },
    });
    expect(starter.dialog()?.kind).toBe('inputs');
    expect(mock.calls).toContain('resolveCommand null reset-to draft');
    await starter.confirm();

    expect(mock.calls.some((call) => /^startRun \d+ reset-to draft$/.test(call))).toBe(true);
    expect(runIds).toEqual([runs.log()[0].runId]);
  });

  it('never starts or asks for a greyed-out action', async () => {
    await starter.request('commit', { ...REVERT, resolved: null, greyed: 'Needs ${sha}' }, COMMIT);

    expect(starter.dialog()).toBeNull();
    expect(mock.started).toEqual([]);
  });

  it('greys out every action while another run goes', async () => {
    await starter.request('commit', REVERT, COMMIT);
    await starter.request('working', DISCARD_ALL, { kind: 'nothing' });

    expect(runs.reason(DISCARD_ALL)).toBe('Revert is running');
    expect(starter.dialog()).toBeNull();
    expect(mock.started.map((s) => s.id)).toEqual(['revert']);
  });

  describe('the input dialog', () => {
    it('opens with each input at its default and the command resolved for them', async () => {
      await starter.request('commit', RESET, COMMIT);

      const dialog = starter.dialog();
      expect(dialog?.kind).toBe('inputs');
      expect(dialog?.title).toBe('Reset current branch here');
      expect(dialog?.values).toEqual({ mode: 'mixed', keep: true });
      expect(dialog?.command).toBe('reset-to {"mode":"mixed","keep":true}');
      expect(mock.started).toEqual([]);
    });

    it('starts a text input empty when it has no default', async () => {
      await starter.request('commit', BRANCH_HERE, COMMIT);

      expect(starter.dialog()?.values).toEqual({ name: '' });
    });

    it('starts from the given values over the defaults', async () => {
      await starter.request('commit', RESET, COMMIT, { values: { mode: 'hard' } });

      expect(starter.dialog()?.values).toEqual({ mode: 'hard', keep: true });
    });

    it('resolves the command again as the user types', async () => {
      await starter.request('commit', BRANCH_HERE, COMMIT);
      mock.resolver = (_id, values) => `git switch -c '${values['name']}' 'abc'`;

      await starter.setValue('name', 'feat/x');

      expect(starter.dialog()?.values).toEqual({ name: 'feat/x' });
      expect(starter.dialog()?.command).toBe("git switch -c 'feat/x' 'abc'");
    });

    it('keeps only the latest answer when typing outpaces the backend', async () => {
      await starter.request('commit', BRANCH_HERE, COMMIT);
      mock.resolver = (_id, values) => `cmd ${values['name']}`;

      const first = starter.setValue('name', 'a');
      const second = starter.setValue('name', 'ab');
      await Promise.all([second, first]);

      expect(starter.dialog()?.command).toBe('cmd ab');
    });

    it('shows a command that cannot resolve as its reason and refuses to run', async () => {
      mock.resolver = () => {
        throw 'Needs ${sha}';
      };
      await starter.request('commit', BRANCH_HERE, COMMIT);

      expect(starter.dialog()?.command).toBeNull();
      expect(starter.dialog()?.reason).toBe('Needs ${sha}');

      await starter.confirm();
      expect(mock.started).toEqual([]);
    });

    it('runs with the values given; its Run is the confirmation, so no second dialog', async () => {
      await starter.request('commit', RESET, COMMIT);
      await starter.setValue('mode', 'hard');

      await starter.confirm();

      expect(starter.dialog()).toBeNull();
      expect(mock.started).toEqual([
        {
          place: 'commit',
          id: 'reset-to',
          selection: COMMIT,
          values: { mode: 'hard', keep: true },
        },
      ]);
    });

    it('records the run with the command the dialog showed', async () => {
      await starter.request('commit', RESET, COMMIT);
      mock.startError = 'boom';

      await starter.confirm();

      expect(runs.log()[0].command).toBe('reset-to {"mode":"mixed","keep":true}');
    });

    it('cancels without running', async () => {
      await starter.request('commit', RESET, COMMIT);

      starter.cancel();

      expect(starter.dialog()).toBeNull();
      expect(mock.started).toEqual([]);
    });

    it('loads the local branches for a branch input', async () => {
      mock.branches = ['feature/x', 'main'];
      const rebase = placedAction({
        id: 'rebase-onto',
        label: 'Rebase onto',
        command: 'git rebase ${onto}',
        inputs: [{ name: 'onto', title: null, type: 'branch', default: null }],
      });

      await starter.request('toolbar', rebase, { kind: 'nothing' });

      expect(mock.calls).toContain('localBranches');
      expect(starter.dialog()?.branches).toEqual(['feature/x', 'main']);
    });
  });

  describe('the confirm dialog', () => {
    it('shows the label, the confirm message and the resolved command', async () => {
      await starter.request('working', DISCARD_ALL, { kind: 'nothing' });

      const dialog = starter.dialog();
      expect(dialog?.kind).toBe('confirm');
      expect(dialog?.title).toBe('Discard all changes');
      expect(dialog?.message).toBe('Every change is lost.');
      expect(dialog?.command).toBe('git reset --hard && git clean -fd');
      expect(mock.started).toEqual([]);
    });

    it('has no message for confirm = true', async () => {
      await starter.request('commit', { ...REVERT, confirm: { kind: 'yes' } }, COMMIT);

      expect(starter.dialog()?.message).toBeNull();
    });

    it('runs on Run and does nothing on Cancel', async () => {
      await starter.request('working', DISCARD_ALL, { kind: 'nothing' });
      starter.cancel();
      expect(mock.started).toEqual([]);

      await starter.request('working', DISCARD_ALL, { kind: 'nothing' });
      await starter.confirm();
      expect(mock.started.map((s) => s.id)).toEqual(['discard-all']);
      expect(starter.dialog()).toBeNull();
    });
  });

  describe('an unreviewed action', () => {
    const UNREVIEWED = { ...REVERT, unreviewed: true };

    it('asks first in the confirm dialog with the resolved command, even without confirm', async () => {
      await starter.request('commit', UNREVIEWED, COMMIT);

      const dialog = starter.dialog();
      expect(dialog?.kind).toBe('confirm');
      expect(dialog?.title).toBe('Revert');
      expect(dialog?.command).toBe("git revert --no-edit 'abc'");
      expect(dialog?.unreviewed).toBe(true);
      expect(mock.started).toEqual([]);
    });

    it('runs from the dialog', async () => {
      await starter.request('commit', UNREVIEWED, COMMIT);
      await starter.confirm();

      expect(mock.started.map((s) => s.id)).toEqual(['revert']);
    });

    it('keeps its confirm message', async () => {
      await starter.request('working', { ...DISCARD_ALL, unreviewed: true }, { kind: 'nothing' });

      expect(starter.dialog()?.message).toBe('Every change is lost.');
      expect(starter.dialog()?.unreviewed).toBe(true);
    });

    it('with inputs, asks once in the input dialog, which says it is unreviewed', async () => {
      await starter.request('commit', { ...BRANCH_HERE, unreviewed: true }, COMMIT);

      expect(starter.dialog()?.kind).toBe('inputs');
      expect(starter.dialog()?.unreviewed).toBe(true);
    });

    it('a reviewed action says nothing about it', async () => {
      await starter.request('working', DISCARD_ALL, { kind: 'nothing' });

      expect(starter.dialog()?.unreviewed).toBe(false);
    });
  });
});
