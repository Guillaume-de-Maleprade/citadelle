import { TestBed } from '@angular/core/testing';

import { TreeRef, Worktree } from '../commands/commands';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { TabStore } from '../tabs/tab-store';
import { BranchTreeStore } from './branch-tree-store';
import { WorktreeStore, defaultWorktreeFolder } from './worktree-store';

const repo = (name: string, common = name) => ({
  root: `C:/code/${name}`,
  gitDir: `C:/code/${name}/.git`,
  commonDir: `C:/code/${common}/.git`,
});

const worktree = (path: string, changes: Partial<Worktree> = {}): Worktree => ({
  path,
  branch: null,
  sha: 'a'.repeat(40),
  main: false,
  current: false,
  locked: false,
  missing: false,
  ...changes,
});

const ref = (kind: TreeRef['kind'], name: string): TreeRef => ({
  kind,
  name,
  fullName: `refs/${kind === 'local' ? 'heads' : 'remotes'}/${name}`,
  sha: 'a'.repeat(40),
  current: false,
  ahead: 0,
  behind: 0,
});

describe('defaultWorktreeFolder', () => {
  it('puts the worktree beside the main working tree, a slash in the branch a dash', () => {
    expect(defaultWorktreeFolder(repo('app'), 'feat/login')).toBe('C:/code/app-feat-login');
    expect(defaultWorktreeFolder(repo('app-wt', 'app'), 'fix')).toBe('C:/code/app-fix');
  });
});

describe('WorktreeStore', () => {
  let mock: MockCommands;
  let store: WorktreeStore;
  let tabs: TabStore;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/code/app', repo('app'));
    mock.repos.set('C:/code/app-fix', repo('app-fix', 'app'));
    mock.tabs = { tabs: [{ path: 'C:/code/app', group: null }], groups: [], shown: 0 };
    mock.tree = {
      refs: [ref('local', 'main'), ref('local', 'fix')],
      stashes: [],
      worktrees: [worktree('C:/code/app', { main: true, current: true, branch: 'main' })],
      main: null,
    };
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(WorktreeStore);
    tabs = TestBed.inject(TabStore);
    await tabs.start();
  });

  it('keeps a checked-out exact match after a selectable fuzzy match', async () => {
    mock.tree.refs.push(ref('local', 'ma-in'));
    await store.openCreate();
    store.type('main');

    expect(store.pickerGroups()[0].options.map((option) => option.name)).toEqual(['ma-in', 'main']);
    expect(store.dialog()).toMatchObject({ active: 'refs/heads/ma-in' });
  });

  it('lists local branches, then remote ones with no local twin, the checked-out ones last and disabled', async () => {
    mock.tree.refs.push(
      ref('local', 'alpha'),
      ref('remote', 'origin/HEAD'),
      ref('remote', 'origin/fix'),
      ref('remote', 'origin/feat/x'),
    );
    mock.tree.worktrees.push(worktree('C:/code/app-alpha', { branch: 'alpha' }));

    await store.openCreate({ kind: 'local', name: 'fix' });
    store.openList();

    const option = (name: string, worktree: string | null = null, here = false) => ({
      fullName: `refs/${name.startsWith('origin/') ? 'remotes' : 'heads'}/${name}`,
      name,
      remote: name.startsWith('origin/'),
      worktree,
      here,
    });
    expect(store.pickerGroups()).toEqual([
      {
        title: 'Local',
        options: [option('fix'), option('alpha', 'app-alpha'), option('main', 'app', true)],
      },
      { title: 'Remote', options: [option('origin/feat/x')] },
    ]);
    expect(store.dialog()).toMatchObject({ create: false, picked: 'refs/heads/fix' });
  });

  it('creates a worktree of an existing branch in the default folder, then opens its tab', async () => {
    await store.openCreate({ kind: 'local', name: 'fix' });
    expect(store.dialog()).toMatchObject({
      create: false,
      picked: 'refs/heads/fix',
      folder: 'C:/code/app-fix',
    });

    await store.create();

    expect(mock.calls).toContain('addWorktree C:/code/app-fix fix false');
    expect(tabs.row().tabs.map((tab) => tab.path)).toEqual(['C:/code/app', 'C:/code/app-fix']);
    expect(tabs.shown()?.path).toBe('C:/code/app-fix');
  });

  it('opens on Existing branch with the pick in the field, and its list like a combobox', async () => {
    mock.tree.refs.push(ref('local', 'feat/a'), ref('local', 'feat/b'));

    await store.openCreate();

    expect(store.dialog()).toMatchObject({
      create: false,
      picked: 'refs/heads/feat/a',
      open: false,
      folder: 'C:/code/app-feat-a',
    });
    expect(store.pickerGroups()).toEqual([]);

    // Down opens the list on the pick; the highlight skips main (checked out) and wraps.
    store.move(1);
    expect(store.dialog()).toMatchObject({ open: true, active: 'refs/heads/feat/a' });
    store.move(1);
    store.move(1);
    store.move(1);
    expect(store.dialog()).toMatchObject({ active: 'refs/heads/feat/a' });

    store.type('fb');
    expect(store.pickerGroups().flatMap((g) => g.options.map((o) => o.name))).toEqual(['feat/b']);
    expect(store.dialog()).toMatchObject({
      picked: 'refs/heads/feat/a',
      active: 'refs/heads/feat/b',
    });

    expect(store.enter()).toBe(true);
    expect(store.dialog()).toMatchObject({
      picked: 'refs/heads/feat/b',
      open: false,
      query: '',
      folder: 'C:/code/app-feat-b',
    });
    // The list is closed: Enter goes on to the form's Create.
    expect(store.enter()).toBe(false);
  });

  it('closes the list on Esc, keeping the pick, before Esc closes the dialog', async () => {
    await store.openCreate({ kind: 'local', name: 'fix' });
    store.type('zzz');
    expect(store.enter()).toBe(true);
    expect(store.dialog()).toMatchObject({ open: false, picked: 'refs/heads/fix' });

    store.type('m');
    expect(store.escape()).toBe(true);
    expect(store.dialog()).toMatchObject({ open: false, query: '', picked: 'refs/heads/fix' });
    expect(store.escape()).toBe(false);
  });

  it('highlights the row under the pointer, never a checked-out one', async () => {
    await store.openCreate({ kind: 'local', name: 'fix' });
    store.openList();
    const [fix, main] = store.pickerGroups()[0].options;

    store.hover(main);
    expect(store.dialog()).toMatchObject({ active: fix.fullName });
    store.closeList();
    store.hover(fix);
    expect(store.dialog()).toMatchObject({ open: false });
  });

  it('says what Create will do, and hides the reasons nothing was typed for yet', async () => {
    mock.tree.refs.push(ref('remote', 'origin/feat/x'));
    await store.openCreate({ kind: 'remote', name: 'origin/feat/x' });
    const dialog = () => store.dialog() as never;
    expect(store.summary(dialog())).toBe(
      'Creates branch feat/x, tracking origin/feat/x, in folder app-feat-x',
    );

    await store.openCreate({ kind: 'local', name: 'fix' });
    expect(store.summary(dialog())).toBe('Checks out fix in folder app-fix');

    store.edit({ create: true });
    expect(store.summary(dialog())).toBeNull();
    expect(store.shownReason(dialog())).toBeNull();
    store.edit({ branch: 'main' });
    expect(store.shownReason(dialog())).toBe('That branch exists');
    store.edit({ branch: 'topic' });
    expect(store.summary(dialog())).toBe(
      'Creates branch topic at the current commit, in folder app-topic',
    );
  });

  it('makes a typed folder follow the branch again on Reset', async () => {
    await store.openCreate({ kind: 'local', name: 'fix' });
    store.edit({ folder: 'D:/elsewhere' });

    store.resetFolder();

    expect(store.dialog()).toMatchObject({ folder: 'C:/code/app-fix', folderEdited: false });
  });

  it("checks out a remote branch as a local tracking branch, in the local twin's folder", async () => {
    mock.tree.refs.push(ref('remote', 'origin/feat/x'));

    await store.openCreate({ kind: 'remote', name: 'origin/feat/x' });
    expect(store.dialog()).toMatchObject({ folder: 'C:/code/app-feat-x' });

    await store.create();

    expect(mock.calls).toContain('addWorktree C:/code/app-feat-x feat/x true origin/feat/x');
  });

  it('picks the local twin of a remote branch the picker hides', async () => {
    mock.tree.refs.push(ref('local', 'alpha'), ref('remote', 'origin/fix'));

    await store.openCreate({ kind: 'remote', name: 'origin/fix' });

    expect(store.dialog()).toMatchObject({ create: false, picked: 'refs/heads/fix' });
  });

  it('opens on New branch, with Existing branch greyed, when every branch is checked out', async () => {
    mock.tree.refs = [ref('local', 'main')];

    await store.openCreate({ kind: 'local', name: 'main' });

    const dialog = store.dialog() as never;
    expect(store.dialog()).toMatchObject({ create: true, picked: null });
    expect(store.existingReason(dialog)).toBe('Every branch is already checked out');
    store.edit({ create: false });
    expect(store.dialog()).toMatchObject({ create: true });
  });

  it('keeps a typed folder when the branch changes, and refuses an existing new branch', async () => {
    await store.openCreate();
    store.edit({ create: true, branch: 'main' });
    const dialog = () => store.dialog() as Exclude<ReturnType<typeof store.dialog>, null>;
    expect(store.createReason(dialog() as never)).toBe('That branch exists');

    store.edit({ folder: 'D:/elsewhere' });
    store.edit({ branch: 'topic' });

    expect(store.dialog()).toMatchObject({ branch: 'topic', folder: 'D:/elsewhere' });
    expect(store.createReason(dialog() as never)).toBeNull();
  });

  it('asks before removing a worktree with changes, keeping its tab until confirmed', async () => {
    await tabs.open('C:/code/app-fix', 'new');
    const linked = worktree('C:/code/app-fix', { branch: 'fix' });
    mock.worktreesWithChanges.add(linked.path);

    await store.remove(linked);

    expect(mock.calls).not.toContain('removeWorktree C:/code/app-fix false');
    expect(store.dialog()).toEqual({ kind: 'removeAnyway', path: 'C:/code/app-fix' });
    expect(tabs.row().tabs.map((tab) => tab.path)).toContain('C:/code/app-fix');

    await store.removeAnyway();

    expect(mock.calls).toContain('removeWorktree C:/code/app-fix true');
    expect(tabs.row().tabs.map((tab) => tab.path)).toEqual(['C:/code/app']);
    expect(store.dialog()).toBeNull();
  });

  it('opens a worktree made in a relative folder by its full path', async () => {
    await store.openCreate({ kind: 'local', name: 'fix' });
    store.edit({ folder: '../app-fix' });

    await store.create();

    expect(mock.calls).toContain('addWorktree C:/code/app/../app-fix fix false');
    expect(mock.calls).toContain('watchRepo C:/code/app/../app-fix');
  });

  it('closes the worktree tab before removing it', async () => {
    await tabs.open('C:/code/app-fix', 'new');
    await tabs.show(tabs.row().tabs[0].id);

    await store.remove(worktree('C:/code/app-fix'));

    expect(tabs.row().tabs.map((tab) => tab.path)).toEqual(['C:/code/app']);
    expect(mock.calls).toContain('removeWorktree C:/code/app-fix false');
  });

  it('offers no Remove on the main worktree, Unlock on a locked one and Prune on a missing one', () => {
    const labels = (w: Worktree) => store.menuEntries(w).map((entry) => entry.label);

    expect(labels(worktree('C:/code/app', { main: true, current: true }))).toEqual([]);
    expect(labels(worktree('C:/code/a', { locked: true }))).toEqual(['Open worktree', 'Unlock']);
    expect(labels(worktree('C:/code/b', { missing: true }))).toEqual(['Prune']);
    expect(labels(worktree('C:/code/c'))).toEqual(['Open worktree', 'Remove']);
  });

  it("opens a branch's worktree in place of checking it out", async () => {
    const tree = TestBed.inject(BranchTreeStore);
    tree.snapshot.set({
      main: null,
      refs: [],
      stashes: [],
      worktrees: [
        worktree('C:/code/app', { main: true, current: true, branch: 'main' }),
        worktree('C:/code/app-fix', { branch: 'fix' }),
      ],
    });

    await tree.checkoutRef({ kind: 'local', name: 'fix' });

    expect(tabs.shown()?.path).toBe('C:/code/app-fix');
    expect(mock.calls).not.toContain('switchBranch fix');
  });
});
