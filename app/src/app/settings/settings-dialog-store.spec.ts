import { TestBed } from '@angular/core/testing';
import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { ActionEditorStore } from '../editor/action-editor-store';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ViewSync } from '../refresh/view-sync';
import { SettingsDialogStore } from './settings-dialog-store';

describe('SettingsDialogStore', () => {
  it('holds repo refreshes while Settings is open and applies them when it closes', async () => {
    TestBed.configureTestingModule({ providers: provideMockCommands() });
    const hooks = TestBed.inject(UiCommandHooks);
    const sync = TestBed.inject(ViewSync);
    TestBed.inject(SettingsDialogStore);
    sync.follow('C:/repo');
    let refreshes = 0;
    sync.addView(() => {
      refreshes++;
    });
    hooks.dialog.set('settings');
    TestBed.tick();
    sync.refreshAll();
    await Promise.resolve();
    expect(refreshes).toBe(0);
    hooks.closeDialog();
    TestBed.tick();
    await Promise.resolve();
    expect(refreshes).toBe(1);
  });

  it('opens the action editor on the picked action, even an off no-place one', async () => {
    const mock = new MockCommands();
    const action = placedAction({ id: 'off', enabled: false, places: [], ai: true });
    mock.config = configView({ actions: [action] });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(ConfigStore).start();
    const hooks = TestBed.inject(UiCommandHooks);
    const selection = TestBed.inject(CurrentSelection);
    const store = TestBed.inject(SettingsDialogStore);
    const editor = TestBed.inject(ActionEditorStore);
    hooks.dialog.set('actions');
    selection.set({ kind: 'files', files: ['one.txt'], sha: null });

    store.pick('off');

    expect(editor.form()?.id).toBe('off');
    expect(editor.selection()).toEqual({ kind: 'files', files: ['one.txt'], sha: null });
    expect(hooks.dialog()).toBeNull();
    expect(mock.started).toEqual([]);
    editor.cancel();
    expect(hooks.dialog()).toBe('actions');
  });

  it('opens a blank editor from New action', () => {
    TestBed.configureTestingModule({ providers: provideMockCommands() });
    const store = TestBed.inject(SettingsDialogStore);
    const editor = TestBed.inject(ActionEditorStore);

    store.newAction();

    expect(editor.title()).toBe('New action');
    expect(editor.form()?.places).toEqual([]);
  });
});
