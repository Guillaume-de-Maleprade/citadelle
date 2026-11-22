import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands, snippetsView } from '../commands/mock-commands';
import { SettingsDialogStore } from '../settings/settings-dialog-store';
import { SnippetsStore } from './snippets-store';

describe('Check enabled snippets', () => {
  let mock: MockCommands;

  beforeEach(() => {
    mock = new MockCommands();
    mock.snippets = snippetsView({
      snippets: [
        { name: 'a.css', enabled: true },
        { name: 'b.css', enabled: true },
        { name: 'gone.css', enabled: true },
        { name: 'off.css', enabled: false },
      ],
      applied: [
        { name: 'a.css', css: 'body { color: red; }' },
        { name: 'b.css', css: 'a { color: blue; }' },
      ],
    });
    mock.snippetChecks = [
      { name: 'a.css', file: 'C:/snippets/a.css', diagnostics: [] },
      {
        name: 'b.css',
        file: 'C:/snippets/b.css',
        diagnostics: [
          { kind: 'ignored', line: 1, column: 1, message: '@import ignored' },
          { kind: 'syntax', line: 2, column: 5, message: 'Invalid CSS skipped: "color blue;"' },
        ],
      },
      {
        name: 'gone.css',
        file: 'C:/snippets/gone.css',
        diagnostics: [
          {
            kind: 'read',
            line: null,
            column: null,
            message: 'Could not read gone.css: the file is missing',
          },
        ],
      },
    ];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.head.querySelectorAll('style').forEach((style) => style.remove());
  });

  it('lists the diagnostics by file and changes no preference or styling', async () => {
    await TestBed.inject(SnippetsStore).start();
    const store = TestBed.inject(SettingsDialogStore);
    const snippetsBefore = store.snippets.snippets();
    const stylesBefore = document.head.querySelectorAll('style[data-snippet]').length;

    await store.snippets.check();

    expect(store.snippets.checks()).toEqual(mock.snippetChecks);
    expect(store.snippets.snippets()).toEqual(snippetsBefore);
    expect(document.head.querySelectorAll('style[data-snippet]').length).toBe(stylesBefore);
    expect(mock.calls.filter((call) => call.startsWith('setSnippet'))).toEqual([]);
    expect(mock.calls).toContain('checkSnippets');
  });

  it('shows the saved contents of the latest check, not stale diagnostics', async () => {
    const store = TestBed.inject(SnippetsStore);
    await store.start();
    await store.check();

    mock.snippetChecks = [{ name: 'b.css', file: 'C:/snippets/b.css', diagnostics: [] }];
    await store.check();

    expect(store.checks()).toEqual([
      { name: 'b.css', file: 'C:/snippets/b.css', diagnostics: [] },
    ]);
  });

  it('reports a check that fails without keeping older results', async () => {
    const store = TestBed.inject(SnippetsStore);
    await store.start();
    await store.check();

    mock.snippetCheckError = 'Check failed';
    await store.check();

    expect(store.checks()).toBeNull();
    expect(store.actionError()).toBe('Check failed');
  });
});
