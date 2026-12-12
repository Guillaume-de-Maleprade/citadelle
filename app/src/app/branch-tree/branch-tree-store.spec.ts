import { TestBed } from '@angular/core/testing';

import { Commit, TreeRef } from '../commands/commands';
import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { CurrentSelection } from '../current-selection';
import { MenuStore } from '../menus/menu-store';
import { OperationStore } from '../operation/operation-store';
import { RepoStore } from '../repo-store';
import { ViewSync } from '../refresh/view-sync';
import { PaneFocus } from '../keyboard/pane-focus';
import { NO_CHANGES } from '../refresh/repo-changes';
import { BranchTreeStore, TreeNode } from './branch-tree-store';

const ROOT = 'C:/code/app';
const REPO = { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` };
const ref = (name: string, kind: TreeRef['kind'] = 'local', current = false): TreeRef => ({
  kind,
  name,
  fullName: `refs/${kind === 'local' ? 'heads' : kind === 'remote' ? 'remotes' : 'tags'}/${name}`,
  sha: name,
  current,
  ahead: current ? 2 : 0,
  behind: 0,
});
const commit = (sha: string): Commit => ({
  sha,
  subject: sha,
  authorName: 'Ada',
  authorTime: 0,
  parents: [],
  refs: [],
  head: false,
  files: 0,
});

describe('BranchTreeStore', () => {
  let mock: MockCommands;
  let tree: BranchTreeStore;
  let repos: RepoStore;
  const settle = async () => {
    TestBed.tick();
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  const find = (name: string): TreeNode => {
    const visit = (nodes: TreeNode[]): TreeNode | undefined => {
      for (const node of nodes) {
        if (node.ref?.name === name || node.stash?.name === name) return node;
        const found = visit(node.children);
        if (found) return found;
      }
      return undefined;
    };
    return visit(tree.tree())!;
  };

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set(ROOT, REPO);
    mock.recent = [{ path: ROOT, missing: false }];
    mock.tree.refs = [
      ref('feature/z'),
      ref('zebra'),
      ref('alpha'),
      ref('feature/a', 'local', true),
      ref('origin/feature/x', 'remote'),
      ref('v1', 'tag'),
    ];
    mock.tree.stashes = [{ name: 'stash@{0}', sha: 'saved', subject: 'WIP: saved work' }];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    tree = TestBed.inject(BranchTreeStore);
    await repos.start();
    await repos.openPath(ROOT);
    await settle();
  });

  afterEach(() => vi.useRealTimers());

  it('starts with Local and current branch ancestors open, branches before alphabetic folders', () => {
    expect(tree.tree().map((node) => node.label)).toEqual([
      'Local',
      'Remotes',
      'Tags',
      'Stashes',
      'Worktrees',
    ]);
    expect(tree.rows().map((row) => row.node.label)).toEqual([
      'Local',
      'alpha',
      'zebra',
      'feature',
      'a',
      'z',
      'Remotes',
      'Tags',
      'Stashes',
      'Worktrees',
    ]);
    expect(tree.tree()[0].children.map((node) => node.label)).toEqual([
      'alpha',
      'zebra',
      'feature',
    ]);
    expect(
      tree
        .tree()
        .slice(1)
        .map((node) => node.count),
    ).toEqual([1, 1, 1, 0]);
  });

  it('toggles shown, moving focus to the history only when hiding from inside the tree', () => {
    const focused: string[] = [];
    TestBed.inject(PaneFocus).register('history', () => focused.push('history'));
    const host = document.body.appendChild(document.createElement('app-branch-tree'));
    const inside = host.appendChild(document.createElement('button'));
    const outside = document.body.appendChild(document.createElement('button'));
    try {
      expect(tree.shown()).toBe(true);
      outside.focus();
      tree.toggleShown();
      expect(tree.shown()).toBe(false);
      expect(focused).toEqual([]);
      tree.toggleShown();
      expect(tree.shown()).toBe(true);
      expect(focused).toEqual([]);
      inside.focus();
      tree.toggleShown();
      expect(tree.shown()).toBe(false);
      expect(focused).toEqual(['history']);
      // From the palette: focus sits in its input, and it returns into the tree.
      tree.toggleShown();
      outside.focus();
      TestBed.inject(PaneFocus).returnTo = inside;
      tree.toggleShown();
      expect(focused).toEqual(['history', 'history']);
    } finally {
      TestBed.inject(PaneFocus).returnTo = null;
      host.remove();
      outside.remove();
    }
  });

  it('keeps shown and branch pins per repo while width persists across repos', async () => {
    tree.togglePin(find('alpha').ref!);
    tree.toggleShown();
    tree.resize(325, true);
    await settle();
    expect(tree.tree()[0].label).toBe('Pinned');
    expect(mock.treeStates.get(ROOT)).toEqual({
      shown: false,
      width: 325,
      pins: ['refs/heads/alpha'],
      visibilityRules: {},
    });
    mock.repos.set('other', { ...REPO, root: 'other' });
    await repos.openPath('other');
    await settle();
    expect(tree.state()).toEqual({ shown: true, width: 325, pins: [], visibilityRules: {} });
    await repos.openPath(ROOT);
    await settle();
    expect(tree.state()).toEqual({
      shown: false,
      width: 325,
      pins: ['refs/heads/alpha'],
      visibilityRules: {},
    });
  });

  it('selects a shown branch tip and publishes its branch name without checking out', async () => {
    const node = find('zebra');
    mock.history = [commit(node.ref!.sha)];
    const scope = repos.scope();
    await tree.select(node);
    expect(repos.scope()).toBe(scope);
    expect(repos.detailsSha()).toBe(node.ref!.sha);
    expect(TestBed.inject(CurrentSelection).snapshot()).toEqual({
      kind: 'branch',
      branch: 'zebra',
    });
    expect(mock.treeWrites).toEqual([]);
    expect(mock.calls.some((call) => call.startsWith('switchBranch'))).toBe(false);
  });

  it('keeps its snapshot, tree and rows when a refresh reads an identical tree', async () => {
    await tree.select(find('alpha'));
    const selection = TestBed.inject(CurrentSelection);
    const before = {
      snapshot: tree.snapshot(),
      tree: tree.tree(),
      rows: tree.rows(),
      selected: selection.value(),
    };
    mock.tree = structuredClone(mock.tree);

    await tree.refresh();

    expect(tree.snapshot()).toBe(before.snapshot);
    expect(tree.tree()).toBe(before.tree);
    expect(tree.rows()).toBe(before.rows);
    expect(selection.value()).toBe(before.selected);
  });

  it('selects tags and stashes without changing scope or paging unrelated history', async () => {
    await tree.select(find('alpha'));
    mock.history = [commit('v1')];
    await repos.refresh();
    await tree.select(find('v1'));
    expect(repos.detailsSha()).toBe('v1');
    const calls = mock.calls.length;
    await tree.select(find('stash@{0}'));
    expect(repos.detailsSha()).toBe('saved');
    expect(mock.calls.slice(calls).some((call) => call.startsWith('historyPage'))).toBe(false);
  });

  it('keeps a later tag selection when an earlier branch click finishes looking for its tip', async () => {
    let resolve!: (merges: string[] | null) => void;
    mock.hidingMerges = () =>
      new Promise<string[] | null>((done) => {
        resolve = done;
      });
    const pending = tree.select(find('alpha'));
    mock.hidingMerges = async () => null;
    await tree.select(find('v1'));
    resolve(null);
    await pending;
    expect(repos.detailsSha()).toBe('v1');
    expect(TestBed.inject(CurrentSelection).snapshot()).toEqual({ kind: 'commits', shas: ['v1'] });
  });

  it('refreshes its snapshot once for ref changes and preserves expanded folders', async () => {
    vi.useFakeTimers();
    const sync = TestBed.inject(ViewSync);
    await sync.start();
    mock.calls = [];
    mock.emitRepoChanged({ root: ROOT, changes: { ...NO_CHANGES, index: true } });
    await vi.advanceTimersByTimeAsync(300);
    expect(mock.calls.filter((call) => call === 'branchTree')).toHaveLength(0);
    mock.emitRepoChanged({ root: ROOT, changes: { ...NO_CHANGES, refs: true } });
    await vi.advanceTimersByTimeAsync(300);
    expect(mock.calls.filter((call) => call === 'branchTree')).toHaveLength(1);
    expect(tree.expanded().has('local/folder/feature')).toBe(true);
  });

  it('holds refresh while a row menu is open', async () => {
    vi.useFakeTimers();
    const sync = TestBed.inject(ViewSync);
    const menus = TestBed.inject(MenuStore);
    await sync.start();
    await tree.menu(find('alpha'), { x: 1, y: 1 });
    mock.calls = [];
    mock.emitRepoChanged({ root: ROOT, changes: { ...NO_CHANGES, refs: true } });
    await vi.advanceTimersByTimeAsync(300);
    expect(mock.calls.filter((call) => call === 'branchTree')).toHaveLength(0);
    menus.close();
    await settle();
    expect(mock.calls.filter((call) => call === 'branchTree')).toHaveLength(1);
  });

  it('moves focus without selecting, expands/collapses, filters fuzzily, then Escape clears the filter only', async () => {
    tree.key('Home');
    tree.key('ArrowDown');
    expect(tree.active()).toBe(find('alpha').id);
    expect(repos.detailsSha()).toBeNull();
    tree.key('ArrowUp');
    tree.key('ArrowLeft');
    expect(tree.rows().map((row) => row.node.label)).toEqual([
      'Local',
      'Remotes',
      'Tags',
      'Stashes',
      'Worktrees',
    ]);
    tree.key('ArrowRight');
    tree.key('ArrowRight');
    expect(tree.active()).toBe(find('alpha').id);
    tree.setQuery('ofx');
    expect(tree.rows().map((row) => row.node.label)).toEqual(['Remotes', 'origin', 'feature', 'x']);
    tree.key(' ');
    await settle();
    expect(repos.detailsSha()).toBe('origin/feature/x');
    expect(tree.key('Escape')).toBe(true);
    expect(tree.query()).toBe('');
    expect(tree.key('Escape')).toBe(false);
    expect(tree.shown()).toBe(true);
  });

  it('checks out local, remote and tag rows on Enter but never stashes, and blocks checkout during operations', async () => {
    await tree.checkout(find('alpha'));
    expect(mock.calls).toContain('switchBranch alpha');
    await tree.checkout(find('origin/feature/x'));
    await tree.checkout(find('v1'));
    await tree.checkout(find('stash@{0}'));
    expect(mock.treeWrites).toEqual([
      { action: 'checkoutRemote', name: 'origin/feature/x' },
      { action: 'checkoutTag', name: 'v1' },
    ]);
    TestBed.inject(OperationStore).operation.set({
      kind: 'merge',
      branch: 'alpha',
      onto: 'main',
      commit: null,
      step: null,
      canSkip: false,
      message: null,
      stoppedAt: null,
    });
    await tree.checkout(find('origin/feature/x'));
    expect(mock.treeWrites).toHaveLength(2);
    await tree.select(find('alpha'));
    expect(repos.detailsSha()).toBe('alpha');
  });

  it('shows UI entries and user actions while omitting local-only built-ins on remote rows', async () => {
    mock.placed.branch = [
      'switch-branch',
      'switch-pull',
      'rename-branch',
      'delete-branch',
      'force-delete-branch',
      'merge-branch',
    ].map((id) => placedAction({ id: `builtin.${id}` }));
    mock.placed.branch.push(placedAction({ id: 'my-switch', layer: 'user' }));
    await tree.menu(find('origin/feature/x'), { x: 1, y: 2 });
    const menu = TestBed.inject(MenuStore).menu()!;
    expect(menu.selection).toEqual({ kind: 'branch', branch: 'origin/feature/x' });
    expect(menu.entries.map((entry) => entry.label)).toEqual([
      'Check out as…',
      'Check out in new worktree…',
      'Pin',
    ]);
    expect(menu.actions!.map((action) => action.id)).toEqual(['builtin.merge-branch', 'my-switch']);
  });

  it("offers a remote branch's local twin worktree in place of a new one", async () => {
    const menus = TestBed.inject(MenuStore);
    const labels = async (name: string) => {
      await tree.menu(find(name), { x: 0, y: 0 });
      return menus.menu()!.entries.map((entry) => entry.label);
    };
    const worktree = (path: string, branch: string, current = false) => ({
      path,
      branch,
      sha: 'a'.repeat(40),
      main: current,
      current,
      locked: false,
      missing: false,
    });
    tree.snapshot.set({
      ...tree.snapshot(),
      refs: [
        ...tree.snapshot().refs,
        ref('origin/zebra', 'remote'),
        ref('origin/feature/a', 'remote'),
      ],
      worktrees: [worktree(ROOT, 'feature/a', true), worktree('C:/code/app-zebra', 'zebra')],
    });

    // zebra is checked out in another worktree; feature/a in this one.
    expect(await labels('origin/zebra')).toEqual(['Check out as…', 'Open worktree', 'Pin']);
    expect(await labels('origin/feature/a')).toEqual(['Check out as…', 'Pin']);
  });

  it('hides Switch to branch and Switch and pull on a branch checked out in another worktree', async () => {
    mock.placed.branch = ['switch-branch', 'switch-pull', 'merge-branch'].map((id) =>
      placedAction({ id: `builtin.${id}` }),
    );
    tree.snapshot.set({
      ...tree.snapshot(),
      worktrees: [
        {
          path: 'C:/code/app-alpha',
          branch: 'alpha',
          sha: 'a'.repeat(40),
          main: false,
          current: false,
          locked: false,
          missing: false,
        },
      ],
    });
    await tree.menu(find('alpha'), { x: 0, y: 0 });
    const menu = TestBed.inject(MenuStore).menu()!;
    expect(menu.entries.map((entry) => entry.label)).toContain('Open worktree');
    expect(menu.actions!.map((action) => action.id)).toEqual(['builtin.merge-branch']);
  });

  it('uses the tag commit menu and confirms stash Drop while Apply and Pop run directly', async () => {
    const menus = TestBed.inject(MenuStore);
    await tree.menu(find('v1'), { x: 0, y: 0 });
    expect(menus.menu()!.selection).toEqual({ kind: 'commits', shas: ['v1'] });
    expect(menus.menu()!.entries[0].label).toBe('Delete tag');
    mock.placed.commit = [placedAction()];
    await tree.menu(find('stash@{0}'), { x: 0, y: 0 });
    const menu = menus.menu()!;
    expect(menu.actions).toEqual([]);
    expect(menu.entries.map((entry) => entry.label)).toEqual(['Apply', 'Pop', 'Drop']);
    expect(menu.footer.label).toBe('New commit action…');
    menus.chooseEntry(menu.entries[2]);
    expect(mock.treeWrites).toEqual([]);
    expect(menus.menu()).not.toBeNull();
    menus.chooseEntry(menu.entries[2]);
    await settle();
    expect(mock.treeWrites).toEqual([{ action: 'dropStash', name: 'stash@{0}' }]);
  });

  it('opens a closed section and every folder in one click, then closes every folder but the section', async () => {
    mock.tree.refs = [
      ...mock.tree.refs,
      ref('origin/feature/deep/y', 'remote'),
      ref('upstream/main', 'remote'),
    ];
    await tree.refresh();
    const remotes = tree.tree().find((node) => node.id === 'remotes')!;
    const labels = () => tree.rows().map((row) => row.node.label);
    expect(tree.allFoldersOpen(remotes)).toBe(false);
    expect(labels()).not.toContain('x');

    tree.toggleAllFolders(remotes);
    expect(tree.allFoldersOpen(remotes)).toBe(true);
    const from = labels().indexOf('Remotes');
    expect(labels().slice(from, labels().indexOf('Tags'))).toEqual([
      'Remotes',
      'origin',
      'feature',
      'x',
      'deep',
      'y',
      'upstream',
      'main',
    ]);

    tree.toggleAllFolders(remotes);
    expect(tree.allFoldersOpen(remotes)).toBe(false);
    expect(labels().slice(from, labels().indexOf('Tags'))).toEqual([
      'Remotes',
      'origin',
      'upstream',
    ]);
    // The other sections keep their own chevrons.
    expect(labels()).toContain('a');
  });

  it('opens a closed section whose folders are all open, every folder staying open', async () => {
    mock.tree.refs = [...mock.tree.refs, ref('origin/feature/deep/y', 'remote')];
    await tree.refresh();
    const remotes = tree.tree().find((node) => node.id === 'remotes')!;
    const labels = () => tree.rows().map((row) => row.node.label);
    tree.toggleAllFolders(remotes);
    tree.toggle(remotes);
    expect(labels()).not.toContain('origin');
    expect(tree.allFoldersOpen(remotes)).toBe(false);

    tree.toggleAllFolders(remotes);
    expect(tree.allFoldersOpen(remotes)).toBe(true);
    expect(labels()).toContain('y');
  });
});
