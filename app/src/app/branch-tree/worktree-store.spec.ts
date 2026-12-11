import { TestBed } from '@angular/core/testing';

import { Worktree } from '../commands/commands';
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
    mock.branches = ['main', 'fix'];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(WorktreeStore);
    tabs = TestBed.inject(TabStore);
    await tabs.start();
  });

  it('creates a worktree of an existing branch in the default folder, then opens its tab', async () => {
    await store.openCreate('fix');
    expect(store.dialog()).toMatchObject({
      create: false,
      branch: 'fix',
      folder: 'C:/code/app-fix',
    });

    await store.create();

    expect(mock.calls).toContain('addWorktree C:/code/app-fix fix false');
    expect(tabs.row().tabs.map((tab) => tab.path)).toEqual(['C:/code/app', 'C:/code/app-fix']);
    expect(tabs.shown()?.path).toBe('C:/code/app-fix');
  });

  it('keeps a typed folder when the branch changes, and refuses an existing new branch', async () => {
    await store.openCreate();
    store.edit({ branch: 'main' });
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
    await store.openCreate('fix');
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
