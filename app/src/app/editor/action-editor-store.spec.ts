import { TestBed } from '@angular/core/testing';

import { ConfigChangeView, Selection } from '../commands/commands';
import {
  MockCommands,
  configView,
  editorViewWith,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';
import { ActionEditorStore, canRemove } from './action-editor-store';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };
const COMMIT: Selection = { kind: 'commits', shas: ['abc'] };
const DEPLOY = placedAction({
  id: 'deploy',
  layer: 'user',
  label: 'Deploy',
  command: 'make deploy',
  places: ['toolbar'],
});
const FETCH = placedAction({ id: 'builtin.fetch', label: 'Fetch' });
const SCRIPT = placedAction({ id: 'lint', layer: 'repo', label: 'Lint', command: 'npm run lint' });

function change(id: string, changes: Partial<ConfigChangeView> = {}): ConfigChangeView {
  return {
    id,
    time: '2026-11-17T10:00:00.000Z',
    writer: 'form',
    file: 'user',
    action: 'deploy',
    before: '',
    after: '',
    fields: [],
    undoable: false,
    ...changes,
  };
}

/** Lets the pending check, history read and saves settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    TestBed.tick();
    await Promise.resolve();
  }
}

describe('ActionEditorStore', () => {
  let mock: MockCommands;
  let editor: ActionEditorStore;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/code/app', REPO);
    mock.pickedFolder = 'C:/code/app';
    mock.config = configView({ actions: [FETCH, DEPLOY, SCRIPT] });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    await TestBed.inject(ConfigStore).start();
    await TestBed.inject(RunStore).start();
    editor = TestBed.inject(ActionEditorStore);
    mock.calls = [];
  });

  it('opens a new action with its place ticked and checks it for the selection it opened on', async () => {
    editor.openNew('commit', COMMIT);
    await settle();

    expect(editor.title()).toBe('New action');
    expect(editor.fields()?.places).toEqual(['commit']);
    expect(mock.calls).toContain('editorView  new abc');
  });

  it('fills the id from the label until the id is edited by hand', () => {
    editor.openNew(null, COMMIT);
    editor.update({ label: 'Deploy Now' });
    expect(editor.fields()?.id).toBe('deploy-now');

    editor.setId('ship');
    editor.update({ label: 'Deploy Later' });
    expect(editor.fields()?.id).toBe('ship');
  });

  it('saves a new action to the user file by default and closes', async () => {
    editor.openNew(null, COMMIT);
    editor.update({ label: 'Ship', command: 'make ship' });
    await settle();

    await editor.save();

    expect(mock.savedFields).toEqual([
      {
        fields: expect.objectContaining({ id: 'ship', command: 'make ship' }),
        isNew: true,
        toRepo: false,
      },
    ]);
    expect(editor.isOpen()).toBe(false);
  });

  it('blocks Save while the check reports an error', async () => {
    mock.answerEditorView = () => editorViewWith({ errors: { command: 'A command is required' } });
    editor.openNew(null, COMMIT);
    editor.update({ label: 'Ship' });
    await settle();

    expect(editor.canSave()).toBe(false);
    await editor.save();
    expect(mock.savedFields).toEqual([]);
  });

  it('keeps the dialog open with the refusal when a save fails', async () => {
    mock.editorError = 'action "ship" is already in the user file';
    editor.openNew(null, COMMIT);
    editor.update({ label: 'Ship', command: 'make ship' });
    await settle();

    await editor.save();

    expect(editor.isOpen()).toBe(true);
    expect(editor.error()).toBe('action "ship" is already in the user file');
  });

  it('defaults a repo action edit to the repo file and keeps its id fixed', async () => {
    editor.openEdit('lint', COMMIT);
    await settle();

    expect(editor.title()).toBe('Edit action');
    expect(editor.fields()?.command).toBe('npm run lint');
    expect(editor.toRepo()).toBe(true);
    editor.setId('other');
    expect(editor.fields()?.id).toBe('lint');

    await editor.save();
    expect(mock.savedFields[0]).toMatchObject({ isNew: false, toRepo: true });
  });

  it('saves a repo action to the user file when Save to is switched', async () => {
    editor.openEdit('lint', COMMIT);
    await settle();
    editor.setSaveTo(false);

    await editor.save();
    expect(mock.savedFields[0]).toMatchObject({ isNew: false, toRepo: false });
  });

  it('defaults a user action, a built-in, a new action and a duplicate to the user file', () => {
    editor.openEdit('deploy', COMMIT);
    expect(editor.toRepo()).toBe(false);

    editor.openEdit('builtin.fetch', COMMIT);
    expect(editor.toRepo()).toBe(false);

    editor.openNew(null, COMMIT);
    expect(editor.toRepo()).toBe(false);

    editor.duplicate('lint', COMMIT);
    expect(editor.isNew()).toBe(true);
    expect(editor.toRepo()).toBe(false);
  });

  it('saves an edited built-in as an override in the user file', async () => {
    editor.openEdit('builtin.fetch', COMMIT);
    await settle();
    editor.setSaveTo(true);

    expect(editor.builtIn()).toBe(true);
    expect(editor.toRepo()).toBe(false);
  });

  it('shows the unreviewed bar for an action an agent changed last', async () => {
    mock.emitConfig(configView({ actions: [DEPLOY], unreviewed: ['deploy'] }));
    editor.openEdit('deploy', COMMIT);
    await settle();

    expect(editor.unreviewed()).toBe(true);
  });

  it("links the unreviewed bar to the agent's change in History", async () => {
    mock.emitConfig(configView({ actions: [DEPLOY], unreviewed: ['deploy'] }));
    mock.histories['deploy'] = [
      change('3', { writer: 'mcp', undoable: true }),
      change('2', { writer: 'mcp' }),
      change('1'),
    ];
    editor.openEdit('deploy', COMMIT);
    await settle();
    expect(editor.linkedChange()).toBeNull();

    editor.seeChange();
    expect(editor.tab()).toBe('history');
    expect(editor.linkedChange()).toBe('3');

    editor.toggleHistory();
    editor.toggleHistory();
    expect(editor.linkedChange()).toBeNull();
  });

  it('counts the history and swaps the body for it', async () => {
    mock.histories['deploy'] = [change('2', { undoable: true }), change('1')];
    editor.openEdit('deploy', COMMIT);
    await settle();

    expect(editor.history().length).toBe(2);
    editor.toggleHistory();
    expect(editor.tab()).toBe('history');
  });

  it('undoes a change and reads the history again', async () => {
    mock.histories['deploy'] = [change('2', { undoable: true })];
    editor.openEdit('deploy', COMMIT);
    await settle();
    mock.calls = [];

    await editor.undo('2');

    expect(mock.calls).toEqual(['undoChange 2', 'actionHistory deploy']);
  });

  it('shows the undone action once the config reloads', async () => {
    mock.histories['deploy'] = [change('2', { undoable: true })];
    editor.openEdit('deploy', COMMIT);
    await settle();

    await editor.undo('2');
    mock.emitConfig(configView({ actions: [{ ...DEPLOY, label: 'Deploy (before)' }] }));
    await settle();

    expect(editor.fields()?.label).toBe('Deploy (before)');
  });

  it('shows why an undo was refused', async () => {
    mock.histories['deploy'] = [change('2', { undoable: true })];
    editor.openEdit('deploy', COMMIT);
    await settle();
    mock.editorError = 'action "deploy" changed since 2: undo 3 first';

    await editor.undo('2');

    expect(editor.error()).toBe('action "deploy" changed since 2: undo 3 first');
  });

  it('closes the editor when undoing the creation removes the action', async () => {
    mock.histories['deploy'] = [change('1', { undoable: true })];
    editor.openEdit('deploy', COMMIT);
    await settle();
    mock.emitConfig(configView({ actions: [FETCH] }));

    await editor.undo('1');
    await settle();

    expect(editor.isOpen()).toBe(false);
  });

  it('duplicates an action as a new one with its id suffixed -copy', () => {
    editor.duplicate('deploy', COMMIT);

    expect(editor.title()).toBe('New action');
    expect(editor.fields()?.id).toBe('deploy-copy');
  });

  it('disables an action through the config store', async () => {
    await editor.disable('deploy');

    expect(mock.calls).toEqual(['disableAction deploy']);
  });

  it('resets a built-in by removing its override', async () => {
    editor.openEdit('builtin.fetch', COMMIT);
    await settle();

    await editor.resetToBuiltIn();

    expect(mock.calls).toContain('resetAction builtin.fetch');
    expect(editor.isOpen()).toBe(false);
  });

  it('offers Remove only for an action its top entry defines in the user or repo file', () => {
    expect(canRemove(DEPLOY)).toBe(true);
    expect(canRemove(SCRIPT)).toBe(true);
    expect(canRemove(FETCH)).toBe(false);
    expect(canRemove({ ...FETCH, overriddenBy: ['user'] })).toBe(false);
    expect(canRemove({ ...DEPLOY, overriddenBy: ['repo'] })).toBe(false);
  });

  it('asks before it removes, naming the file and the shortcut that goes with it', async () => {
    mock.config = configView({ actions: [{ ...DEPLOY, shortcut: 'ctrl+shift+d' }] });
    await TestBed.inject(ConfigStore).start();
    mock.calls = [];

    editor.askRemove('deploy');

    expect(editor.removing()).toEqual({
      id: 'deploy',
      title: 'Remove action "Deploy"?',
      lines: ['This removes it from config.toml.', 'Its shortcut ctrl+shift+d goes with it.'],
    });
    expect(mock.calls).toEqual([]);
  });

  it('warns that the repo file is shared when it removes a repo action', () => {
    editor.askRemove('lint');

    expect(editor.removing()?.lines).toEqual([
      'This removes it from .citadelle.toml.',
      'This file is committed and shared with the repo.',
    ]);
  });

  it('does not ask to remove a built-in or an override', () => {
    editor.askRemove('builtin.fetch');

    expect(editor.removing()).toBeNull();
  });

  it('removes nothing when the confirm is cancelled', () => {
    editor.openEdit('deploy', COMMIT);
    editor.askRemove('deploy');

    editor.cancelRemove();

    expect(editor.removing()).toBeNull();
    expect(editor.isOpen()).toBe(true);
    expect(mock.calls).not.toContain('removeAction deploy');
  });

  it('removes the action once confirmed and goes back to the actions list', async () => {
    const hooks = TestBed.inject(UiCommandHooks);
    editor.openEdit('deploy', COMMIT, { fromList: true });
    editor.remove();

    await editor.confirmRemove();

    expect(mock.calls).toContain('removeAction deploy');
    expect(editor.removing()).toBeNull();
    expect(editor.isOpen()).toBe(false);
    expect(hooks.dialog()).toBe('actions');
  });

  it('keeps the editor open and shows a failure toast when the removal fails', async () => {
    editor.openEdit('deploy', COMMIT);
    editor.remove();
    mock.editorError = 'config.toml is read-only';

    await editor.confirmRemove();

    expect(editor.removing()).toBeNull();
    expect(editor.isOpen()).toBe(true);
    expect(TestBed.inject(RunStore).toasts()[0]).toMatchObject({
      kind: 'failure',
      title: 'Remove failed',
    });
  });

  it("tests the editor's fields on the selection it opened on and follows that run's output", async () => {
    editor.openEdit('deploy', COMMIT);
    await settle();
    editor.update({ command: 'make deploy --dry-run' });
    await settle();

    await editor.test();

    expect(mock.started).toEqual([{ place: null, id: 'deploy', selection: COMMIT, values: {} }]);
    expect(mock.calls.some((call) => /^startRun \d+ deploy draft$/.test(call))).toBe(true);
    expect(editor.testRun()?.label).toBe('Deploy');
  });

  it('asks for inputs before a Test, as a normal run does', async () => {
    editor.openEdit('deploy', COMMIT);
    editor.update({
      inputs: [
        {
          name: 'env',
          type: 'text',
          title: '',
          default: '',
          options: [],
          value: '',
          checked: false,
        },
      ],
    });
    await settle();

    await editor.test();

    expect(TestBed.inject(ActionStarter).dialog()?.kind).toBe('inputs');
    expect(mock.started).toEqual([]);
  });

  it('goes back to the actions list when it was opened from there', async () => {
    const hooks = TestBed.inject(UiCommandHooks);
    hooks.dialog.set('actions');
    editor.openEdit('deploy', COMMIT, { fromList: true });
    expect(hooks.dialog()).toBeNull();

    editor.cancel();

    expect(hooks.dialog()).toBe('actions');
  });
});
