import { TestBed } from '@angular/core/testing';
import { PlacedAction } from '../commands/commands';
import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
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

  it('keeps the latest picked detail when backend responses arrive out of order', async () => {
    const mock = new MockCommands();
    const first = placedAction({ id: 'first' });
    const second = placedAction({ id: 'second' });
    mock.config = configView({ actions: [first, second] });
    const replies: ((action: PlacedAction) => void)[] = [];
    mock.actionDetail = () => new Promise((resolve) => replies.push(resolve));
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(ConfigStore).start();
    const hooks = TestBed.inject(UiCommandHooks);
    const store = TestBed.inject(SettingsDialogStore);
    hooks.dialog.set('actions');
    store.pick('first');
    TestBed.tick();
    store.pick('second');
    TestBed.tick();
    replies[1](second);
    await Promise.resolve();
    replies[0](first);
    await Promise.resolve();
    expect(store.detail()?.id).toBe('second');
    hooks.closeDialog();
    TestBed.tick();
    expect(store.detail()).toBeNull();
  });

  it('inspects an off no-place action for the selection and follows config reloads without running it', async () => {
    const mock = new MockCommands();
    const action = placedAction({ id: 'off', enabled: false, places: [], ai: true });
    mock.config = configView({ actions: [action] });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(ConfigStore).start();
    const hooks = TestBed.inject(UiCommandHooks);
    const selection = TestBed.inject(CurrentSelection);
    const store = TestBed.inject(SettingsDialogStore);
    hooks.dialog.set('actions');
    selection.set({ kind: 'files', files: ['one.txt'], sha: null });
    store.pick('off');
    TestBed.tick();
    await Promise.resolve();
    expect(store.detail()?.id).toBe('off');
    expect(store.marks()).toEqual(['off', 'AI actions are off']);
    mock.emitConfig(configView({ actions: [{ ...action, label: 'Renamed', enabled: true }] }));
    TestBed.tick();
    await Promise.resolve();
    expect(store.detail()?.label).toBe('Renamed');
    expect(store.marks()).toEqual(['AI actions are off']);
    expect(mock.started).toEqual([]);
    expect(mock.calls).toContain('actionDetail off files one.txt');
    hooks.closeDialog();
    TestBed.tick();
    expect(store.detail()).toBeNull();
  });
});
