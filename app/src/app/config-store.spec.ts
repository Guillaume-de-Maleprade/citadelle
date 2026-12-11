import { TestBed } from '@angular/core/testing';

import { MockCommands, configView, provideMockCommands } from './commands/mock-commands';
import { ConfigStore } from './config-store';

const USER_FILE = 'C:\\Users\\me\\AppData\\Roaming\\Citadelle\\config.toml';
const BROKEN = {
  file: USER_FILE,
  message: `${USER_FILE}:2:9\n2 | theme = dark\n  |         ^\ninvalid string`,
};

describe('ConfigStore', () => {
  let mock: MockCommands;
  let store: ConfigStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(ConfigStore);
  });

  it('starts with the theme from the user file', async () => {
    mock.config = configView({
      settings: {
        theme: 'light',
        aiActions: false,
        timeFormat: 'system',
        historyStyle: 'stacked',
        graph: true,
        graphWidth: 'per-row',
        graphGlow: 'selected',
        collapseMerges: true,
        branchTreePerRepo: false,
        groupWorktreeTabs: true,
      },
    });

    await store.start();

    expect(store.theme()).toBe('light');
  });

  it('shows a startup error the same way as a reload error', async () => {
    mock.config = configView({ errors: [BROKEN] });

    await store.start();

    expect(store.errors()).toEqual([BROKEN]);
  });

  it('follows live reloads and clears the error on the next good load', async () => {
    await store.start();

    mock.emitConfig(configView({ errors: [BROKEN] }));
    expect(store.errors()).toEqual([BROKEN]);

    mock.emitConfig(
      configView({
        settings: {
          theme: 'light',
          aiActions: false,
          timeFormat: 'system',
          historyStyle: 'stacked',
          graph: true,
          graphWidth: 'per-row',
          graphGlow: 'selected',
          collapseMerges: true,
          branchTreePerRepo: false,
          groupWorktreeTabs: true,
        },
      }),
    );
    expect(store.errors()).toEqual([]);
    expect(store.theme()).toBe('light');
  });

  it('shows a refused save as a toast', async () => {
    mock.saveError = 'Settings not saved: the user file has an error.';
    await store.start();

    await store.set({ theme: 'light' });

    expect(store.saveError()).toBe('Settings not saved: the user file has an error.');
    expect(store.theme()).toBe('system');

    // The next save that works clears it.
    mock.saveError = null;
    await store.set({ theme: 'light' });
    expect(store.saveError()).toBeNull();
  });

  it('saves explicit settings choices and applies both only on the config reload', async () => {
    await store.start();
    await store.set({ theme: 'light' });
    await store.set({ aiActions: true });
    // Nothing changes until the watcher reloads the saved file (spec §2).
    expect(store.theme()).toBe('system');
    expect(store.aiActions()).toBe(false);
    mock.emitConfig(
      configView({
        settings: {
          theme: 'light',
          aiActions: true,
          timeFormat: 'system',
          historyStyle: 'stacked',
          graph: true,
          graphWidth: 'per-row',
          graphGlow: 'selected',
          collapseMerges: true,
          branchTreePerRepo: false,
          groupWorktreeTabs: true,
        },
      }),
    );
    expect(store.theme()).toBe('light');
    expect(store.aiActions()).toBe(true);
    expect(mock.calls).toEqual([
      'loadConfig',
      'setSettings {"theme":"light"}',
      'setSettings {"aiActions":true}',
    ]);
  });

  it('reads dates in the OS regional format, the clock forced by time_format', async () => {
    mock.osDateLocale = { locale: 'fr-FR', hour12: true };
    await store.start();
    expect(store.dateStyle()).toEqual({ locale: 'fr-FR', hour12: true });

    await store.set({ timeFormat: '24h' });
    expect(mock.calls).toContain('setSettings {"timeFormat":"24h"}');
    mock.emitConfig(
      configView({
        settings: {
          theme: 'dark',
          aiActions: false,
          timeFormat: '24h',
          historyStyle: 'stacked',
          graph: true,
          graphWidth: 'per-row',
          graphGlow: 'selected',
          collapseMerges: true,
          branchTreePerRepo: false,
          groupWorktreeTabs: true,
        },
      }),
    );
    expect(store.dateStyle()).toEqual({ locale: 'fr-FR', hour12: false });
  });

  it('shows the graph, per-row wide, until the config says otherwise', async () => {
    expect([store.graph(), store.graphWidth()]).toEqual([true, 'per-row']);
    await store.start();

    await store.set({ graph: false });
    await store.set({ graphWidth: 'fixed' });
    expect(mock.calls).toEqual([
      'loadConfig',
      'setSettings {"graph":false}',
      'setSettings {"graphWidth":"fixed"}',
    ]);
    mock.emitConfig(
      configView({
        settings: {
          theme: 'dark',
          aiActions: false,
          timeFormat: 'system',
          historyStyle: 'stacked',
          graph: false,
          graphWidth: 'fixed',
          graphGlow: 'selected',
          collapseMerges: true,
          branchTreePerRepo: false,
          groupWorktreeTabs: true,
        },
      }),
    );
    expect([store.graph(), store.graphWidth()]).toEqual([false, 'fixed']);
  });

  it('collapses merges until the config says otherwise, and saves the switch', async () => {
    expect(store.collapseMerges()).toBe(true);
    await store.start();
    await store.set({ collapseMerges: false });
    expect(mock.calls).toEqual(['loadConfig', 'setSettings {"collapseMerges":false}']);
    mock.emitConfig(configView({ settings: { ...configView().settings, collapseMerges: false } }));
    expect(store.collapseMerges()).toBe(false);
  });

  it('keeps the AI setting when a write is refused and shows its error', async () => {
    await store.start();
    mock.saveError = BROKEN.message;
    await store.toggleAiActions();
    expect(store.aiActions()).toBe(false);
    expect(store.saveError()).toBe(BROKEN.message);
  });
});
