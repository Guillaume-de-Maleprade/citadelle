import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands, snippetsView } from '../commands/mock-commands';
import { ThemeStore } from '../theme';
import { SnippetsStore } from './snippets-store';
import { APP_WINDOW } from '../app-window';

/** The snippet stylesheets in `<head>`, in document order. */
function applied(): string[] {
  return [...document.head.querySelectorAll('style[data-snippet]')].map(
    (style) => `${style.getAttribute('data-snippet')}: ${style.textContent}`,
  );
}

const FOLDER = 'C:\\Users\\me\\AppData\\Roaming\\Citadelle\\snippets';

describe('SnippetsStore', () => {
  let mock: MockCommands;
  let store: SnippetsStore;

  beforeEach(() => {
    mock = new MockCommands();
    mock.snippetCss = { 'a.css': 'body { color: red; }', 'b.css': 'body { color: blue; }' };
    mock.snippets = snippetsView({
      folder: FOLDER,
      snippets: [
        { name: 'a.css', enabled: true },
        { name: 'b.css', enabled: false },
      ],
      applied: [{ name: 'a.css', css: 'body { color: red; }' }],
    });
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(SnippetsStore);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.head.querySelectorAll('style').forEach((style) => style.remove());
  });

  it('never styles the Settings window, which still lists the snippets', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [...provideMockCommands(mock), { provide: APP_WINDOW, useValue: 'settings' }],
    });
    store = TestBed.inject(SnippetsStore);

    await store.start();

    expect(applied()).toEqual([]);
    expect(store.snippets().map((snippet) => snippet.name)).toEqual(['a.css', 'b.css']);
  });

  it('applies the enabled snippets at startup, after the styles already in place', async () => {
    const builtIn = document.createElement('style');
    document.head.append(builtIn);

    await store.start();

    expect(store.snippets()).toEqual([
      { name: 'a.css', enabled: true },
      { name: 'b.css', enabled: false },
    ]);
    expect(applied()).toEqual(['a.css: body { color: red; }']);
    expect(document.head.lastElementChild?.getAttribute('data-snippet')).toBe('a.css');
  });

  it('applies a newly enabled snippet in list order and removes a disabled one', async () => {
    await store.start();

    await store.setEnabled('b.css', true);
    expect(store.snippets()[1]).toEqual({ name: 'b.css', enabled: true });
    expect(applied()).toEqual(['a.css: body { color: red; }', 'b.css: body { color: blue; }']);

    await store.setEnabled('a.css', false);
    expect(applied()).toEqual(['b.css: body { color: blue; }']);
    expect(mock.calls).toEqual(
      expect.arrayContaining(['setSnippetEnabled b.css true', 'setSnippetEnabled a.css false']),
    );
  });

  it('keeps snippets after styles added later, such as component styles', async () => {
    await store.start();

    document.head.append(document.createElement('style'));
    await new Promise((resolve) => setTimeout(resolve));

    expect(document.head.lastElementChild?.getAttribute('data-snippet')).toBe('a.css');
  });

  it('never changes the dark/light mode', async () => {
    const themes = TestBed.inject(ThemeStore);
    themes.set('light');
    TestBed.tick();

    await store.start();
    await store.setEnabled('b.css', true);
    TestBed.tick();

    expect(themes.theme()).toBe('light');
    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('shows a bypassed session and file errors, and a failed save', async () => {
    const error = { file: `${FOLDER}\\a.css`, message: 'Could not read a.css: locked' };
    mock.snippets = snippetsView({
      folder: FOLDER,
      snippets: [{ name: 'a.css', enabled: true }],
      bypassed: true,
      errors: [error],
    });
    await store.start();

    expect(store.bypassed()).toBe(true);
    expect(store.errors()).toEqual([error]);
    expect(applied()).toEqual([]);

    mock.snippetError = 'Snippet choice not saved: denied';
    await store.setEnabled('a.css', false);
    expect(store.actionError()).toBe('Snippet choice not saved: denied');
  });

  it('follows file changes: edits, new files, read errors, recovery and deletion', async () => {
    await store.start();
    const readError = { file: `${FOLDER}\\a.css`, message: 'Could not read a.css: locked' };

    // A saved edit and a new file, which arrives disabled.
    mock.emitSnippets(
      snippetsView({
        folder: FOLDER,
        snippets: [
          { name: 'a.css', enabled: true },
          { name: 'b.css', enabled: false },
          { name: 'new.css', enabled: false },
        ],
        applied: [{ name: 'a.css', css: 'body { color: green; }' }],
      }),
    );
    expect(store.snippets().map((snippet) => snippet.name)).toEqual(['a.css', 'b.css', 'new.css']);
    expect(applied()).toEqual(['a.css: body { color: green; }']);

    // The file became unreadable: its last version stays, with its error.
    mock.emitSnippets({ ...mock.snippets, errors: [readError] });
    expect(store.errors()).toEqual([readError]);
    expect(applied()).toEqual(['a.css: body { color: green; }']);

    // Corrected: the error clears and the latest CSS applies.
    mock.emitSnippets({
      ...mock.snippets,
      applied: [{ name: 'a.css', css: 'body { color: teal; }' }],
      errors: [],
    });
    expect(store.errors()).toEqual([]);
    expect(applied()).toEqual(['a.css: body { color: teal; }']);

    // Deleted: the entry and its styling go.
    mock.emitSnippets(
      snippetsView({
        folder: FOLDER,
        snippets: [
          { name: 'b.css', enabled: false },
          { name: 'new.css', enabled: false },
        ],
      }),
    );
    expect(store.snippets().map((snippet) => snippet.name)).toEqual(['b.css', 'new.css']);
    expect(applied()).toEqual([]);
  });

  it('suspends all styling and resumes the enabled snippets in order under the active mode', async () => {
    const themes = TestBed.inject(ThemeStore);
    themes.set('light');
    TestBed.tick();
    mock.snippets = snippetsView({
      snippets: [
        { name: 'b.css', enabled: true },
        { name: 'a.css', enabled: true },
      ],
      applied: [
        { name: 'b.css', css: 'body { color: blue; }' },
        { name: 'a.css', css: 'body { color: red; }' },
      ],
      manualOrder: true,
    });
    await store.start();

    await store.setSuspended(true);
    expect(store.suspended()).toBe(true);
    expect(applied()).toEqual([]);
    expect(store.snippets()).toEqual([
      { name: 'b.css', enabled: true },
      { name: 'a.css', enabled: true },
    ]);
    expect(store.manualOrder()).toBe(true);

    await store.setSuspended(false);
    expect(store.suspended()).toBe(false);
    expect(applied()).toEqual(['b.css: body { color: blue; }', 'a.css: body { color: red; }']);
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(mock.calls).toEqual(
      expect.arrayContaining(['setSnippetsSuspended true', 'setSnippetsSuspended false']),
    );
  });

  it('applies no incoming update while suspended or bypassed', async () => {
    await store.start();
    const css = [{ name: 'a.css', css: 'body { color: green; }' }];

    mock.emitSnippets(snippetsView({ snippets: store.snippets(), applied: css, suspended: true }));
    expect(store.suspended()).toBe(true);
    expect(applied()).toEqual([]);

    mock.emitSnippets(snippetsView({ snippets: store.snippets(), applied: css, bypassed: true }));
    expect(store.bypassed()).toBe(true);
    expect(applied()).toEqual([]);

    mock.emitSnippets(snippetsView({ snippets: store.snippets(), applied: css }));
    expect(applied()).toEqual(['a.css: body { color: green; }']);
  });

  it('shows a suspension that failed to save', async () => {
    await store.start();
    mock.snippetError = 'Snippet suspension not saved: denied';

    await store.setSuspended(true);

    expect(store.actionError()).toBe('Snippet suspension not saved: denied');
    expect(store.suspended()).toBe(false);
    expect(applied()).toEqual(['a.css: body { color: red; }']);
  });

  it('opens the snippets folder', async () => {
    await store.openFolder();

    expect(mock.calls).toContain('openSnippetsFolder');
  });

  it('opens the developer tools to inspect the interface', async () => {
    await store.inspect();

    expect(mock.calls).toContain('openDevtools');
    expect(store.actionError()).toBeNull();
  });
});
