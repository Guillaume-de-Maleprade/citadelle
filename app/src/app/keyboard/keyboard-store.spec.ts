import { TestBed } from '@angular/core/testing';
import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { RepoStore } from '../repo-store';
import { PaletteStore } from '../palette/palette-store';
import { ActionStarter } from '../runs/action-starter';
import { KeyboardStore } from './keyboard-store';
import { PaneFocus } from './pane-focus';
import { TrustStore } from '../trust/trust-store';

describe('keyboard routing', () => {
  let mock: MockCommands;
  let keyboard: KeyboardStore;
  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/repo', {
      root: 'C:/repo',
      gitDir: 'C:/repo/.git',
      commonDir: 'C:/repo/.git',
    });
    mock.recent = [{ path: 'C:/repo', missing: false }];
    mock.shortcuts = [
      placedAction({
        id: 'ask',
        places: [],
        shortcut: 'ctrl+u',
        inputs: [{ type: 'text', name: 'name', title: null, default: null }],
      }),
      placedAction({ id: 'steal', shortcut: 'ctrl+p' }),
      placedAction({ id: 'function', shortcut: 'f6' }),
    ];
    mock.config = configView({ actions: mock.shortcuts });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(RepoStore).start();
    await TestBed.inject(ConfigStore).start();
    keyboard = TestBed.inject(KeyboardStore);
  });
  it('gives reserved keys precedence over actions and leaves Ctrl+Shift+P unbound', async () => {
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }));
    expect(TestBed.inject(PaletteStore).isOpen()).toBe(true);
    expect(mock.started).toEqual([]);
    TestBed.inject(PaletteStore).close();
    const shifted = new KeyboardEvent('keydown', {
      key: 'P',
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
    });
    await keyboard.handle(shifted);
    expect(shifted.defaultPrevented).toBe(false);
  });
  it('uses the current selection and existing input dialog for shortcuts even without a place', async () => {
    TestBed.inject(CurrentSelection).set({ kind: 'branch', branch: 'feature/x' });
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'u', ctrlKey: true }));
    const starter = TestBed.inject(ActionStarter);
    expect(starter.dialog()?.kind).toBe('inputs');
    await starter.confirm();
    expect(mock.started[0]).toMatchObject({
      id: 'ask',
      place: null,
      selection: { kind: 'branch', branch: 'feature/x' },
    });
  });
  it('routes AZERTY pane focus, keeps commit reserved outside its box and does not run actions behind dialogs', async () => {
    let focused = false;
    TestBed.inject(PaneFocus).register('branches', () => {
      focused = true;
    });
    await keyboard.handle(
      new KeyboardEvent('keydown', { key: '&', code: 'Digit1', ctrlKey: true }),
    );
    expect(focused).toBe(true);
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true });
    await keyboard.handle(event);
    expect(event.defaultPrevented).toBe(true);
    expect(mock.commits).toEqual([]);
    await TestBed.inject(PaletteStore).show();
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'F6' }));
    expect(mock.started).toEqual([]);
  });
  it('lets the trust review own the keyboard and closes it with Escape', async () => {
    mock.review = { hash: 'abc', actions: [], diff: null };
    const trust = TestBed.inject(TrustStore);
    await trust.openReview();
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'F6' }));
    expect(mock.started).toEqual([]);
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(trust.review()).toBeNull();
  });
});
