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
import { ActionEditorStore } from '../editor/action-editor-store';
import { PaneFocus } from './pane-focus';
import { TrustStore } from '../trust/trust-store';
import { BranchTreeStore } from '../branch-tree/branch-tree-store';
import { UpdateStore } from '../updates/update-store';
import { UiCommands } from './ui-commands';
import { LayoutStore } from '../layout-store';
import { SnippetsStore } from '../snippets/snippets-store';
import { FileDiff } from '../commands/commands';
import { DiffCollapse } from '../diff/collapse';
import { ZonesStore } from '../zones/zones-store';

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
    await TestBed.inject(RepoStore).openPath('C:/repo');
    await TestBed.inject(ConfigStore).start();
    keyboard = TestBed.inject(KeyboardStore);
  });
  it('opens Settings with Ctrl+, and the actions list with Ctrl+Shift+A', async () => {
    const ui = TestBed.inject(UiCommands);
    await keyboard.handle(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }));
    expect(mock.calls).toContain('openSettingsWindow');
    await keyboard.handle(
      new KeyboardEvent('keydown', { key: 'A', ctrlKey: true, shiftKey: true }),
    );
    expect(ui.dialog()).toBe('actions');
  });
  it('opens the log folder from the command palette', async () => {
    await TestBed.inject(UiCommands).run('open-log-folder');
    expect(mock.calls).toContain('openLogFolder');
  });
  it('checks for updates from the command palette and reports the result', async () => {
    await TestBed.inject(UiCommands).run('check-updates');
    expect(TestBed.inject(UpdateStore).prompt()).toEqual({ kind: 'up-to-date' });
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
  it('closes the Remove confirm with Escape and leaves the editor open', async () => {
    const editor = TestBed.inject(ActionEditorStore);
    mock.config = configView({ actions: [placedAction({ id: 'mine', layer: 'user' })] });
    await TestBed.inject(ConfigStore).start();
    editor.openEdit('mine', { kind: 'nothing' });
    editor.remove();
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'F6' }));
    expect(mock.started).toEqual([]);
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(editor.removing()).toBeNull();
    expect(editor.isOpen()).toBe(true);
    expect(mock.calls).not.toContain('removeAction mine');
  });
  it('shows and hides the branch tree on Ctrl+B and opens the palette on its branch picker with Ctrl+Shift+B', async () => {
    const tree = TestBed.inject(BranchTreeStore);
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(tree.shown()).toBe(true);
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }));
    expect(tree.shown()).toBe(false);
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(mock.treeStates.get('C:/repo')?.shown).toBe(false);
    await keyboard.handle(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }));
    expect(tree.shown()).toBe(true);
    mock.branches = ['main', 'feature/x'];
    const palette = TestBed.inject(PaletteStore);
    expect(palette.isOpen()).toBe(false);
    const switchBranch = () =>
      keyboard.handle(new KeyboardEvent('keydown', { key: 'B', ctrlKey: true, shiftKey: true }));
    await switchBranch();
    expect(palette.isOpen()).toBe(true);
    expect(palette.mode()).toBe('branches');
    expect(palette.items().map((row) => row.label)).toEqual(['feature/x', 'main']);
    expect(palette.items()[palette.active()].label).toBe('main');
    expect(tree.shown()).toBe(true);
    await switchBranch();
    expect(palette.isOpen()).toBe(false);
    const entries = TestBed.inject(UiCommands).entries();
    expect(entries.find((entry) => entry.id === 'toggle-branch-tree')).toMatchObject({
      label: 'Toggle branch tree',
      shortcut: 'ctrl+b',
      greyed: null,
    });
    expect(entries.find((entry) => entry.id === 'switch-branch')?.shortcut).toBe('ctrl+shift+b');
  });
  it('lists Toggle diff view in the palette, unbound, and saves the new view', async () => {
    const commands = TestBed.inject(UiCommands);
    expect(commands.entries().find((entry) => entry.id === 'diff-view')).toMatchObject({
      label: 'Toggle diff view',
      shortcut: null,
      greyed: null,
    });

    await commands.run('diff-view');

    expect(TestBed.inject(LayoutStore).layout().diffView).toBe('unified');
    expect(mock.layout.diffView).toBe('unified');
  });

  it('lists Toggle line wrap in the palette, unbound, and saves the new choice', async () => {
    const commands = TestBed.inject(UiCommands);
    expect(commands.entries().find((entry) => entry.id === 'wrap-lines')).toMatchObject({
      label: 'Toggle line wrap',
      shortcut: null,
      greyed: null,
    });

    await commands.run('wrap-lines');

    expect(mock.layout.wrapLines).toBe(true);
  });

  it('lists Collapse all diffs / Expand all diffs, acting on the focused pane, else the changes pane', async () => {
    const file = (path: string, added = 1): FileDiff => ({
      status: 'M',
      path,
      oldPath: null,
      added,
      removed: 0,
      binary: null,
      hunks: [],
    });
    const zoneFile = { ...file('zone.rs'), untracked: false };
    TestBed.inject(ZonesStore).changes.set({ unstaged: [zoneFile], staged: [], conflicted: [] });
    const repos = TestBed.inject(RepoStore);
    repos.details.set({
      sha: 'abc',
      subject: 's',
      message: 's',
      parents: [],
      refs: [],
      files: [file('commit.rs'), file('big.lock', 900)],
      author: { name: 'a', email: 'a@x', time: 0 },
      committer: { name: 'a', email: 'a@x', time: 0 },
    });
    const commands = TestBed.inject(UiCommands);
    const collapse = TestBed.inject(DiffCollapse);
    for (const [id, label] of [
      ['collapse-all-diffs', 'Collapse all diffs'],
      ['expand-all-diffs', 'Expand all diffs'],
    ]) {
      expect(commands.entries().find((entry) => entry.id === id)).toMatchObject({
        label,
        shortcut: null,
        greyed: null,
      });
    }

    await commands.run('collapse-all-diffs');
    expect(collapse.in('unstaged').isCollapsed(zoneFile)).toBe(true);
    expect(collapse.in(null).isCollapsed(file('commit.rs'))).toBe(false);

    const details = document.body.appendChild(document.createElement('app-commit-details'));
    const inside = details.appendChild(document.createElement('div'));
    TestBed.inject(PaneFocus).returnTo = inside;
    await commands.run('expand-all-diffs');
    expect(collapse.in(null).isCollapsed(file('big.lock', 900))).toBe(false);
    expect(collapse.in('unstaged').isCollapsed(zoneFile)).toBe(true);
    details.remove();
  });

  it('lists Suspend CSS snippets in the palette, then Resume once suspended', async () => {
    const snippets = TestBed.inject(SnippetsStore);
    await snippets.start();
    const commands = TestBed.inject(UiCommands);
    expect(commands.entries().find((entry) => entry.id === 'snippets-suspend')).toMatchObject({
      label: 'Suspend CSS snippets',
      shortcut: null,
      greyed: null,
    });

    await commands.run('snippets-suspend');

    expect(snippets.suspended()).toBe(true);
    expect(mock.calls).toContain('setSnippetsSuspended true');
    expect(commands.entries().find((entry) => entry.id === 'snippets-suspend')?.label).toBe(
      'Resume CSS snippets',
    );
  });
});
