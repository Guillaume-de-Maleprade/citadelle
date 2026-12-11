import { TestBed } from '@angular/core/testing';

import { Selection } from '../commands/commands';
import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { ActionEditorStore } from '../editor/action-editor-store';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { MenuStore } from './menu-store';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };
const FILES: Selection = { kind: 'files', files: ['a.ts', 'b.ts'], sha: null };
const COPY_PATH = placedAction({
  id: 'copy-path',
  label: 'Copy path',
  places: ['file'],
  resolved: null,
  greyed: 'Works on one item only',
});
const LINT = placedAction({
  id: 'lint',
  label: 'Lint',
  places: ['file'],
  multi: true,
  resolved: "eslint 'a.ts' 'b.ts'",
});
const AT = { x: 40, y: 80 };

describe('MenuStore', () => {
  let mock: MockCommands;
  let menus: MenuStore;
  let starter: ActionStarter;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/code/app', REPO);
    mock.pickedFolder = 'C:/code/app';
    mock.placed = { file: [COPY_PATH, LINT] };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath(mock.pickedFolder!);
    menus = TestBed.inject(MenuStore);
    starter = TestBed.inject(ActionStarter);
    mock.calls = [];
  });

  it('ends with New ‹place› action…, which opens the editor with that place ticked', async () => {
    await menus.open(AT, 'file', FILES);

    const footer = menus.menu()?.footer;
    expect(footer?.label).toBe('New file action…');
    menus.chooseEntry(footer!);

    const editor = TestBed.inject(ActionEditorStore);
    expect(menus.menu()).toBeNull();
    expect(editor.fields()?.places).toEqual(['file']);
    expect(editor.selection()).toEqual(FILES);
  });

  it('ends a menu of UI-built entries only with New ‹place› action… too', async () => {
    const apply = vi.fn();
    await menus.open(
      AT,
      'commit',
      { kind: 'commits', shas: ['abc'] },
      [{ label: 'Apply', run: apply }],
      { uiOnly: true },
    );

    const menu = menus.menu();
    expect(mock.calls).toEqual([]);
    expect(menu?.actions).toEqual([]);
    expect(menu?.footer.label).toBe('New commit action…');
    menus.chooseEntry(menu!.footer);
    expect(TestBed.inject(ActionEditorStore).fields()?.places).toEqual(['commit']);
  });

  it('opens the entry menu of an action: edit, disable, duplicate, new', async () => {
    await menus.open(AT, 'file', FILES);
    await menus.openEntry(AT, LINT);

    const menu = menus.menu();
    expect(menu?.entries.map((entry) => entry.label)).toEqual([
      'Edit action…',
      'Disable',
      'Duplicate…',
    ]);
    expect(menu?.actions).toEqual([]);
    expect(menu?.footer.label).toBe('New file action…');

    mock.config = configView({ actions: [LINT] });
    await TestBed.inject(ConfigStore).start();
    menus.chooseEntry(menu!.entries[0]);
    expect(TestBed.inject(ActionEditorStore).fields()?.id).toBe('lint');
  });

  it('disables an action from its entry menu', async () => {
    await menus.openEntry(AT, LINT, 'toolbar', { kind: 'nothing' });

    menus.chooseEntry(menus.menu()!.entries[1]);
    await Promise.resolve();

    expect(mock.calls).toContain('disableAction lint');
  });

  it('adds Remove to the entry menu of a user or repo action, and asks before it removes', async () => {
    const mine = placedAction({ id: 'mine', layer: 'user', label: 'Mine' });
    mock.config = configView({ actions: [mine] });
    await TestBed.inject(ConfigStore).start();
    await menus.openEntry(AT, mine, 'toolbar', { kind: 'nothing' });

    const entries = menus.menu()!.entries;
    expect(entries.map((entry) => entry.label)).toEqual([
      'Edit action…',
      'Disable',
      'Duplicate…',
      'Remove',
    ]);
    menus.chooseEntry(entries[3]);

    expect(menus.menu()).toBeNull();
    expect(TestBed.inject(ActionEditorStore).removing()?.id).toBe('mine');
    expect(mock.calls).not.toContain('removeAction mine');
  });

  it('leaves Remove out for a built-in and for an overridden action', async () => {
    const overridden = placedAction({ id: 'lint', layer: 'repo', overriddenBy: ['user'] });
    for (const action of [placedAction(), overridden]) {
      await menus.openEntry(AT, action, 'toolbar', { kind: 'nothing' });
      expect(menus.menu()!.entries.map((entry) => entry.label)).not.toContain('Remove');
    }
  });

  it("lists the place's actions for the selection of the pane it opened in", async () => {
    await menus.open(AT, 'file', FILES);

    expect(mock.calls).toEqual(['placeActions file files a.ts,b.ts']);
    const menu = menus.menu();
    expect(menu?.at).toEqual(AT);
    expect(menu?.actions?.map((a) => a.id)).toEqual(['copy-path', 'lint']);
  });

  it('keeps greyed-out actions in the menu with their reason', async () => {
    await menus.open(AT, 'file', FILES);

    expect(menus.reason(menus.menu()!.actions![0])).toBe('Works on one item only');
    expect(menus.reason(menus.menu()!.actions![1])).toBeNull();
  });

  it('puts the UI-built entries first', async () => {
    const stage = vi.fn();
    await menus.open(AT, 'file', FILES, [{ label: 'Stage file', run: stage }]);

    expect(menus.menu()?.entries.map((e) => e.label)).toEqual(['Stage file']);

    menus.chooseEntry(menus.menu()!.entries[0]);
    expect(stage).toHaveBeenCalledOnce();
    expect(menus.menu()).toBeNull();
  });

  it('starts a chosen action for its place and selection, and closes', async () => {
    await menus.open(AT, 'file', FILES);

    await menus.choose(LINT);

    expect(menus.menu()).toBeNull();
    expect(mock.started).toEqual([{ place: 'file', id: 'lint', selection: FILES, values: {} }]);
  });

  it('opens the input dialog for a chosen action with inputs', async () => {
    const tag = placedAction({
      id: 'tag-here',
      label: 'Tag',
      places: ['commit'],
      inputs: [{ name: 'name', title: 'Tag name', type: 'text', default: null }],
    });
    mock.placed = { commit: [tag] };
    await menus.open(AT, 'commit', { kind: 'commits', shas: ['abc'] });

    await menus.choose(tag);

    expect(starter.dialog()?.title).toBe('Tag');
    expect(mock.started).toEqual([]);
  });

  it('does nothing for a greyed-out action', async () => {
    await menus.open(AT, 'file', FILES);

    await menus.choose(COPY_PATH);

    expect(mock.started).toEqual([]);
  });

  it('drops a late answer for a menu already closed or replaced', async () => {
    mock.placed = { file: [COPY_PATH], branch: [placedAction({ id: 'merge-branch' })] };
    const first = menus.open(AT, 'file', FILES);
    const second = menus.open(AT, 'branch', { kind: 'branch', branch: 'main' });
    await Promise.all([second, first]);

    expect(menus.menu()?.place).toBe('branch');
    expect(menus.menu()?.actions?.map((a) => a.id)).toEqual(['merge-branch']);

    const third = menus.open(AT, 'file', FILES);
    menus.close();
    await third;
    expect(menus.menu()).toBeNull();
  });
});
