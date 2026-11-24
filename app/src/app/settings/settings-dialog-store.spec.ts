import { TestBed } from '@angular/core/testing';
import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
  snippetsView,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { ActionEditorStore } from '../editor/action-editor-store';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ViewSync } from '../refresh/view-sync';
import { SnippetsStore } from '../snippets/snippets-store';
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

    expect(editor.fields()?.id).toBe('off');
    expect(editor.selection()).toEqual({ kind: 'files', files: ['one.txt'], sha: null });
    expect(hooks.dialog()).toBeNull();
    expect(mock.started).toEqual([]);
    editor.cancel();
    expect(hooks.dialog()).toBe('actions');
  });

  describe('Command line (§28.3)', () => {
    const FOLDER = 'C:\\Program Files\\Citadelle';

    async function openSettings(mock: MockCommands) {
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      const hooks = TestBed.inject(UiCommandHooks);
      const store = TestBed.inject(SettingsDialogStore);
      hooks.dialog.set('settings');
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve));
      return store;
    }

    it('shows the folder and whether it is on PATH when Settings opens', async () => {
      const mock = new MockCommands();
      mock.commandLine = { folder: FOLDER, onPath: true, alias: false };

      const store = await openSettings(mock);

      expect(store.commandLine()).toEqual({ folder: FOLDER, onPath: true, alias: false });
    });

    it('does not read the command line for the actions list', async () => {
      const mock = new MockCommands();
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      TestBed.inject(SettingsDialogStore);
      TestBed.inject(UiCommandHooks).dialog.set('actions');
      TestBed.tick();
      await Promise.resolve();

      expect(mock.calls).not.toContain('commandLineState');
    });

    it('adds the folder to PATH, then removes it, showing the new state each time', async () => {
      const mock = new MockCommands();
      mock.commandLine = { folder: FOLDER, onPath: false, alias: false };
      const store = await openSettings(mock);

      await store.setOnPath(true);
      expect(store.commandLine()?.onPath).toBe(true);

      await store.setOnPath(false);
      expect(store.commandLine()?.onPath).toBe(false);
      expect(mock.calls).toEqual(expect.arrayContaining(['setOnPath true', 'setOnPath false']));
    });

    it('adds and removes the cit alias', async () => {
      const mock = new MockCommands();
      mock.commandLine = { folder: FOLDER, onPath: true, alias: false };
      const store = await openSettings(mock);

      await store.setCitAlias(true);
      expect(store.commandLine()?.alias).toBe(true);

      await store.setCitAlias(false);
      expect(store.commandLine()?.alias).toBe(false);
    });

    it('shows a failed PATH write and keeps the last known state', async () => {
      const mock = new MockCommands();
      mock.commandLine = { folder: FOLDER, onPath: false, alias: false };
      const store = await openSettings(mock);
      mock.commandLineError = 'Access is denied. (os error 5)';

      await store.setOnPath(true);

      expect(store.error()).toBe('Access is denied. (os error 5)');
      expect(store.commandLine()?.onPath).toBe(false);
    });
  });

  describe('CSS snippets', () => {
    it('lists the snippets, toggles one and opens their folder', async () => {
      const mock = new MockCommands();
      mock.snippetCss = { 'new.css': 'a { color: red; }' };
      mock.snippets = snippetsView({ snippets: [{ name: 'new.css', enabled: false }] });
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      await TestBed.inject(SnippetsStore).start();
      const store = TestBed.inject(SettingsDialogStore);

      await store.toggleSnippet({ name: 'new.css', enabled: false });
      expect(store.snippets.snippets()).toEqual([{ name: 'new.css', enabled: true }]);

      await store.toggleSnippet({ name: 'new.css', enabled: true });
      expect(store.snippets.snippets()).toEqual([{ name: 'new.css', enabled: false }]);

      await store.snippets.openFolder();
      expect(mock.calls).toEqual(
        expect.arrayContaining([
          'setSnippetEnabled new.css true',
          'setSnippetEnabled new.css false',
          'openSnippetsFolder',
        ]),
      );
      TestBed.resetTestingModule();
    });

    it('drops a dragged row in its new place, restyles in that order and resets to alphabetical', async () => {
      const mock = new MockCommands();
      mock.snippetCss = { 'a.css': 'a {}', 'b.css': 'b {}', 'c.css': 'c {}' };
      mock.snippets = snippetsView({
        snippets: [
          { name: 'a.css', enabled: true },
          { name: 'b.css', enabled: false },
          { name: 'c.css', enabled: true },
        ],
        applied: [
          { name: 'a.css', css: 'a {}' },
          { name: 'c.css', css: 'c {}' },
        ],
      });
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      await TestBed.inject(SnippetsStore).start();
      const store = TestBed.inject(SettingsDialogStore);
      const styles = () =>
        [...document.head.querySelectorAll('style[data-snippet]')].map((style) =>
          style.getAttribute('data-snippet'),
        );
      expect(store.snippets.manualOrder()).toBe(false);

      await store.dropSnippet(2, 0);

      expect(mock.calls).toContain('setSnippetOrder c.css,a.css,b.css');
      expect(store.snippets.snippets()).toEqual([
        { name: 'c.css', enabled: true },
        { name: 'a.css', enabled: true },
        { name: 'b.css', enabled: false },
      ]);
      expect(store.snippets.manualOrder()).toBe(true);
      expect(styles()).toEqual(['c.css', 'a.css']);

      // Dropping a row where it was saves nothing.
      await store.dropSnippet(1, 1);
      expect(mock.calls.filter((call) => call.startsWith('setSnippetOrder'))).toHaveLength(1);

      await store.dropSnippet(0, 2);
      expect(store.snippets.snippets().map((snippet) => snippet.name)).toEqual([
        'a.css',
        'b.css',
        'c.css',
      ]);

      await store.snippets.resetOrder();
      expect(mock.calls).toContain('resetSnippetOrder');
      expect(store.snippets.manualOrder()).toBe(false);
      expect(styles()).toEqual(['a.css', 'c.css']);
      TestBed.resetTestingModule();
    });

    it('shows a reorder that fails to save', async () => {
      const mock = new MockCommands();
      mock.snippets = snippetsView({
        snippets: [
          { name: 'a.css', enabled: false },
          { name: 'b.css', enabled: false },
        ],
      });
      mock.snippetError = 'Snippet order not saved: denied';
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      await TestBed.inject(SnippetsStore).start();
      const store = TestBed.inject(SettingsDialogStore);

      await store.dropSnippet(0, 1);

      expect(store.snippets.actionError()).toBe('Snippet order not saved: denied');
      expect(store.snippets.snippets().map((snippet) => snippet.name)).toEqual(['a.css', 'b.css']);
      TestBed.resetTestingModule();
    });

    it('updates the list and errors from file changes while repo refreshes are held', async () => {
      const mock = new MockCommands();
      mock.snippets = snippetsView({ snippets: [{ name: 'a.css', enabled: true }] });
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      await TestBed.inject(SnippetsStore).start();
      const store = TestBed.inject(SettingsDialogStore);
      TestBed.inject(UiCommandHooks).dialog.set('settings');
      TestBed.tick();
      const error = { file: 'C:/Citadelle/snippets/a.css', message: 'Could not read a.css' };

      mock.emitSnippets(
        snippetsView({
          snippets: [
            { name: 'a.css', enabled: true },
            { name: 'b.css', enabled: false },
          ],
          errors: [error],
        }),
      );

      expect(store.snippets.snippets()).toEqual([
        { name: 'a.css', enabled: true },
        { name: 'b.css', enabled: false },
      ]);
      expect(store.snippets.errors()).toEqual([error]);
      TestBed.resetTestingModule();
    });

    it('suspends and resumes all snippets from the global switch', async () => {
      const mock = new MockCommands();
      mock.snippets = snippetsView({ snippets: [{ name: 'a.css', enabled: true }] });
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      await TestBed.inject(SnippetsStore).start();
      const store = TestBed.inject(SettingsDialogStore);

      await store.toggleSuspended();
      expect(store.snippets.suspended()).toBe(true);
      expect(store.snippets.snippets()).toEqual([{ name: 'a.css', enabled: true }]);

      await store.toggleSuspended();
      expect(store.snippets.suspended()).toBe(false);
      expect(mock.calls).toEqual(
        expect.arrayContaining(['setSnippetsSuspended true', 'setSnippetsSuspended false']),
      );
      TestBed.resetTestingModule();
    });
  });

  it('opens a blank editor from New action', () => {
    TestBed.configureTestingModule({ providers: provideMockCommands() });
    const store = TestBed.inject(SettingsDialogStore);
    const editor = TestBed.inject(ActionEditorStore);

    store.newAction();

    expect(editor.title()).toBe('New action');
    expect(editor.fields()?.places).toEqual([]);
  });

  describe('Layout (§27)', () => {
    it('shows the zones stacked and the diffs split until told otherwise', () => {
      TestBed.configureTestingModule({ providers: provideMockCommands() });
      const store = TestBed.inject(SettingsDialogStore);

      expect(store.layout.layout().zoneOrientation).toBe('stacked');
      expect(store.layout.layout().diffView).toBe('split');
    });

    it('saves the picked zones and diff view to app state, not config, and applies them live', () => {
      const mock = new MockCommands();
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      const store = TestBed.inject(SettingsDialogStore);

      store.layout.setZoneOrientation('sideBySide');
      store.layout.setDiffView('unified');

      expect(store.layout.layout().zoneOrientation).toBe('sideBySide');
      expect(store.layout.layout().diffView).toBe('unified');
      expect(mock.layout.zoneOrientation).toBe('sideBySide');
      expect(mock.layout.diffView).toBe('unified');
      expect(mock.calls).toEqual(['saveLayout', 'saveLayout']);
    });

    it('does not save a choice that is already on', () => {
      const mock = new MockCommands();
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      const store = TestBed.inject(SettingsDialogStore);

      store.layout.setZoneOrientation('stacked');
      store.layout.setDiffView('split');

      expect(mock.calls).toEqual([]);
    });
  });

  it('opens the third-party notices from Licenses', async () => {
    const commands = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(commands) });
    const store = TestBed.inject(SettingsDialogStore);

    await store.openLicenses();

    expect(commands.calls).toContain('openLicenses');
  });
});
