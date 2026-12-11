import { ComponentFixture, TestBed } from '@angular/core/testing';

import { App } from './app';
import { Commit, FileDiff } from './commands/commands';
import {
  MockCommands,
  placedAction,
  provideMockCommands,
  snippetsView,
} from './commands/mock-commands';
import { ActionEditorStore } from './editor/action-editor-store';
import { UiCommandHooks } from './keyboard/ui-command-hooks';
import { MenuStore } from './menus/menu-store';
import { PARTS } from './snippets/css-surface';
import { PaletteStore } from './palette/palette-store';
import { RunStore } from './runs/run-store';
import { DEFAULT_TREE_STATE } from './branch-tree/saved-tree-state';

/**
 * The supported customization surface (`docs/css-surface.md`, ADR 0003):
 * the documented `data-ui` parts and `data-ui-*` states, as a snippet
 * selects them. Only those names are asserted, never the structure around
 * them.
 */

const ROOT = 'C:/code/app';
const REPO = { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` };

function commit(sha: string, subject: string): Commit {
  return {
    sha,
    subject,
    authorName: 'A',
    authorTime: 0,
    parents: [],
    refs: [],
    head: false,
    files: 0,
  };
}

function file(path: string): FileDiff {
  return {
    status: 'M',
    path,
    oldPath: null,
    added: 1,
    removed: 0,
    binary: null,
    hunks: [{ header: '@@ -1 +1,2 @@', lines: [] }],
  };
}

describe('customization surface', () => {
  let mock: MockCommands;
  let fixture: ComponentFixture<App>;

  async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  /** The elements a snippet reaches with `[data-ui~="<part>"]`. */
  function part(name: string): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(`[data-ui~="${name}"]`)];
  }

  function label(element: HTMLElement): string {
    return element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  /** Starts the window on a repo like the one the WebView2 smoke uses. */
  async function start(snippetCss = ''): Promise<void> {
    if (snippetCss) {
      mock.snippets = snippetsView({
        snippets: [{ name: 'mine.css', enabled: true }],
        applied: [{ name: 'mine.css', css: snippetCss }],
      });
    }
    fixture = TestBed.createComponent(App);
    document.body.append(fixture.nativeElement);
    await settle();
  }

  beforeAll(() => {
    // jsdom lays nothing out.
    Element.prototype.scrollIntoView ??= () => undefined;
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  beforeEach(() => {
    mock = new MockCommands();
    mock.repos.set(ROOT, REPO);
    mock.launch = ROOT;
    mock.history = [commit('a1', 'Second'), commit('b2', 'First')];
    mock.counts = { unstaged: 1, staged: 1 };
    mock.changes = {
      unstaged: [{ ...file('src/edited.ts'), untracked: false }],
      staged: [{ ...file('src/staged.ts'), untracked: false }],
      conflicted: [{ ...file('src/clash.ts'), conflicts: 1 }],
    };
    mock.treeState = structuredClone(DEFAULT_TREE_STATE);
    mock.tree = {
      refs: [
        {
          kind: 'local',
          name: 'main',
          fullName: 'refs/heads/main',
          sha: 'a1',
          current: true,
          ahead: 0,
          behind: 0,
        },
        {
          kind: 'local',
          name: 'topic',
          fullName: 'refs/heads/topic',
          sha: 'b2',
          current: false,
          ahead: 0,
          behind: 0,
        },
      ],
      stashes: [],
      worktrees: [],
      main: null,
    };
    mock.placed.toolbar = [
      placedAction({ id: 'fetch', label: 'Fetch' }),
      placedAction({ id: 'push', label: 'Push', greyed: 'Nothing to push' }),
    ];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
  });

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
    document.head.querySelectorAll('style[data-snippet]').forEach((style) => style.remove());
  });

  it('names the major parts of the main window', async () => {
    await start();

    for (const name of [
      'title-bar',
      'tab-row',
      'tab',
      'toolbar',
      'branch-tree-toggle',
      'branch-tree',
      'history',
      'divider',
      'changes',
      'commit-box',
    ]) {
      expect(part(name), name).not.toHaveLength(0);
    }
    expect(part('zone').map((zone) => zone.dataset['zone'])).toEqual(['unstaged', 'staged']);
    expect(part('history-row').map(label)).toEqual([
      expect.stringContaining('Commit Changes'),
      expect.stringContaining('Second'),
      expect.stringContaining('First'),
    ]);
    expect(part('branch-row').map(label)).toEqual(
      expect.arrayContaining([expect.stringContaining('main'), expect.stringContaining('topic')]),
    );
    expect(part('file-diff').map(label)).toEqual([
      expect.stringContaining('src/clash.ts'),
      expect.stringContaining('src/edited.ts'),
    ]);
    expect(part('action').map(label)).toEqual(
      expect.arrayContaining([expect.stringContaining('Fetch'), expect.stringContaining('Push')]),
    );
  });

  it("lists every part the window renders in Settings' reference", async () => {
    await start();
    const listed = new Set(PARTS.map((part) => part.name));
    const rendered = [...document.querySelectorAll<HTMLElement>('[data-ui]')].flatMap((element) =>
      element.dataset['ui']!.split(/\s+/),
    );

    expect(rendered.filter((name) => !listed.has(name))).toEqual([]);
  });

  it('marks selected, current, greyed-out, conflicted and collapsed states', async () => {
    await start();

    const selectedRows = () =>
      part('history-row').filter((row) => row.hasAttribute('data-ui-selected'));
    expect(selectedRows().map(label)).toEqual([expect.stringContaining('Commit Changes')]);
    part('history-row')[1].click();
    await settle();
    expect(selectedRows().map(label)).toEqual([expect.stringContaining('Second')]);
    expect(part('commit-details')).toHaveLength(1);
    expect(part('changes')).toHaveLength(0);

    expect(
      part('branch-row')
        .filter((row) => row.hasAttribute('data-ui-current'))
        .map(label),
    ).toEqual([expect.stringContaining('main')]);

    expect(
      part('action')
        .filter((button) => button.hasAttribute('data-ui-greyed'))
        .map(label),
    ).toEqual([expect.stringContaining('Push')]);

    part('history-row')[0].click();
    await settle();
    expect(
      part('file-diff')
        .filter((diff) => diff.hasAttribute('data-ui-conflicted'))
        .map(label),
    ).toEqual([expect.stringContaining('src/clash.ts')]);
    const edited = part('file-diff').find((diff) => label(diff).includes('src/edited.ts'))!;
    expect(edited.hasAttribute('data-ui-selected')).toBe(false);
    edited.querySelector('header')!.click();
    await settle();
    expect(
      part('file-diff')
        .filter((diff) => diff.hasAttribute('data-ui-selected'))
        .map(label),
    ).toEqual([expect.stringContaining('src/edited.ts')]);

    // A new tab opens Unstaged and collapses Staged (spec §16.1).
    const collapsed = (zone: string) =>
      part('zone')
        .find((z) => z.dataset['zone'] === zone)!
        .hasAttribute('data-ui-collapsed');
    expect(collapsed('unstaged')).toBe(false);
    expect(collapsed('staged')).toBe(true);
  });

  it('marks the branch row selected in the branch tree', async () => {
    await start();

    const topic = part('branch-row').find((row) => label(row).includes('topic'))!;
    topic.click();
    await settle();

    expect(
      part('branch-row')
        .filter((row) => row.hasAttribute('data-ui-selected'))
        .map(label),
    ).toEqual([expect.stringContaining('topic')]);
  });

  it('opens the branch panel on its filter, with no title (#85)', async () => {
    await start();

    const [panel] = part('branch-panel');
    expect(panel.querySelector('h1, h2, h3, h4, header')).toBeNull();
    expect(panel.textContent).not.toMatch(/\bBranches\b/);
    expect(panel.firstElementChild?.matches('input[aria-label^="Filter"]')).toBe(true);
  });

  it('shows and hides the branch tree from the toggle at the left end of the toolbar', async () => {
    await start();
    const [toggle] = part('branch-tree-toggle');
    expect(toggle.closest('[data-ui="toolbar"]')?.firstElementChild).toBe(toggle);
    expect(part('title-bar')[0].querySelector('[data-ui="branch-tree-toggle"]')).toBeNull();
    expect(toggle.getAttribute('aria-label')).toBe('Hide branch tree');
    expect(toggle.getAttribute('aria-description')).toBe('Hide branch tree (Ctrl+B)');
    expect(part('branch-panel')).toHaveLength(1);
    toggle.click();
    await settle();
    expect(toggle.getAttribute('aria-label')).toBe('Show branch tree');
    expect(toggle.getAttribute('aria-description')).toBe('Show branch tree (Ctrl+B)');
    expect(part('branch-panel')).toHaveLength(0);
    expect(mock.treeStates.get(ROOT)?.shown).toBe(false);
    toggle.click();
    await settle();
    expect(part('branch-panel')).toHaveLength(1);
  });

  it('names the dialogs and overlays, the stage 2 action editor included', async () => {
    await start();

    TestBed.inject(UiCommandHooks).dialog.set('actions');
    await settle();
    expect(part('actions-list')).toHaveLength(1);
    TestBed.inject(UiCommandHooks).closeDialog();

    TestBed.inject(ActionEditorStore).openNew('toolbar', { kind: 'nothing' });
    await settle();
    expect(part('action-editor')).toHaveLength(1);
    TestBed.inject(ActionEditorStore).cancel();
    await settle();

    await TestBed.inject(PaletteStore).show();
    await settle();
    expect(part('command-palette')).toHaveLength(1);
    expect(part('palette-entry')).not.toHaveLength(0);
    TestBed.inject(PaletteStore).close();

    await TestBed.inject(MenuStore).open({ x: 0, y: 0 }, 'toolbar', { kind: 'nothing' });
    await settle();
    expect(part('context-menu')).toHaveLength(1);
    expect(part('menu-item')).not.toHaveLength(0);

    TestBed.inject(RunStore).openLog();
    await settle();
    expect(part('run-log')).toHaveLength(1);
  });

  it('applies snippets through the supported names without changing the theme or actions', async () => {
    await start(`
      :root { --accent: rgb(1, 2, 3); }
      :root[data-theme='light'] { --accent: rgb(4, 5, 6); }
      [data-ui~="branch-tree"] { display: none; }
      [data-ui~="history-row"][data-ui-selected] { font-weight: 700; }
      [data-ui~="action"][data-ui-greyed] { visibility: hidden; }
    `);

    expect(getComputedStyle(part('branch-tree')[0]).display).toBe('none');
    expect(getComputedStyle(part('history-row')[0]).fontWeight).toBe('700');
    const [fetch, push] = part('action');
    expect(getComputedStyle(push).visibility).toBe('hidden');
    expect(getComputedStyle(fetch).visibility).not.toBe('hidden');
    const accent = () =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent').replace(/\s/g, '');
    expect(accent()).toBe('rgb(1,2,3)');
    document.documentElement.dataset['theme'] = 'light';
    expect(accent()).toBe('rgb(4,5,6)');
    document.documentElement.dataset['theme'] = 'dark';

    // A hidden part keeps working, and the saved theme stays the user's choice.
    fetch.click();
    await settle();
    expect(mock.started.map((run) => run.id)).toEqual(['fetch']);
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(mock.calls.filter((call) => call.startsWith('setSettings'))).toEqual([]);
  });
});
