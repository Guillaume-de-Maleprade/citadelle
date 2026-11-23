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
    await settle();
  });

  afterEach(() => vi.useRealTimers());

  it('starts with Local and current branch ancestors open, branches before alphabetic folders', () => {
    expect(tree.tree().map((node) => node.label)).toEqual(['Local', 'Remotes', 'Tags', 'Stashes']);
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
    ).toEqual([1, 1, 1]);
  });

  it('opens after 400ms and closes 300ms after leaving, cancelling each timer on reentry', () => {
    vi.useFakeTimers();
    tree.enterPointer();
    vi.advanceTimersByTime(399);
    expect(tree.visible()).toBe(false);
    tree.leavePointer();
    vi.advanceTimersByTime(500);
    expect(tree.visible()).toBe(false);
    tree.enterPointer();
    vi.advanceTimersByTime(400);
    expect(tree.visible()).toBe(true);
    tree.leavePointer();
    vi.advanceTimersByTime(299);
    expect(tree.visible()).toBe(true);
    tree.enterPointer();
    vi.advanceTimersByTime(1);
    expect(tree.visible()).toBe(true);
    tree.leavePointer();
    vi.advanceTimersByTime(300);
    expect(tree.visible()).toBe(false);
    tree.setPinned(true);
    tree.leavePointer();
    vi.advanceTimersByTime(1000);
    expect(tree.visible()).toBe(true);
  });

  it('toggles pinned, moving focus to the history only when unpinning from inside the tree', () => {
    const focused: string[] = [];
    TestBed.inject(PaneFocus).register('history', () => focused.push('history'));
    const host = document.body.appendChild(document.createElement('app-branch-tree'));
    const inside = host.appendChild(document.createElement('button'));
    const outside = document.body.appendChild(document.createElement('button'));
    try {
      inside.focus();
      tree.togglePinned();
      expect(tree.pinned()).toBe(true);
      expect(focused).toEqual([]);
      outside.focus();
      tree.togglePinned();
      expect(tree.pinned()).toBe(false);
      expect(focused).toEqual([]);
      tree.togglePinned();
      inside.focus();
      tree.togglePinned();
      expect(tree.pinned()).toBe(false);
      expect(focused).toEqual(['history']);
      // From the palette: focus sits in its input, and it returns into the tree.
      tree.togglePinned();
      outside.focus();
      TestBed.inject(PaneFocus).returnTo = inside;
      tree.togglePinned();
      expect(focused).toEqual(['history', 'history']);
    } finally {
      TestBed.inject(PaneFocus).returnTo = null;
      host.remove();
      outside.remove();
    }
  });

  it('keeps branch pins per repo while pinning and width persist across repos', async () => {
    tree.togglePin(find('alpha').ref!);
    tree.setPinned(true);
    tree.resize(325, true);
    await settle();
    expect(tree.tree()[0].label).toBe('Pinned');
    expect(mock.treeStates.get(ROOT)).toEqual({
      pinned: true,
      width: 325,
      pins: ['refs/heads/alpha'],
    });
    mock.repos.set('other', { ...REPO, root: 'other' });
    await repos.openPath('other');
    await settle();
    expect(tree.state()).toEqual({ pinned: true, width: 325, pins: [] });
    await repos.openPath(ROOT);
    await settle();
    expect(tree.state().pins).toEqual(['refs/heads/alpha']);
  });

  it('selects a branch tip and publishes its full branch name without checking out', async () => {
    const node = find('origin/feature/x');
    mock.history = [commit(node.ref!.sha)];
    await tree.select(node);
    expect(repos.scope()).toEqual({ kind: 'branch', name: 'refs/remotes/origin/feature/x' });
    expect(repos.detailsSha()).toBe(node.ref!.sha);
    expect(TestBed.inject(CurrentSelection).snapshot()).toEqual({
      kind: 'branch',
      branch: 'origin/feature/x',
    });
    expect(mock.treeWrites).toEqual([]);
    expect(mock.calls.some((call) => call.startsWith('switchBranch'))).toBe(false);
    await repos.returnToHead();
    expect(repos.scope()).toEqual({ kind: 'head' });
  });

  it('selects tags and stashes without changing scope or paging unrelated history', async () => {
    await tree.select(find('alpha'));
    mock.history = [commit('v1')];
    await repos.refresh();
    await tree.select(find('v1'));
    expect(repos.detailsSha()).toBe('v1');
    const calls = mock.calls.length;
    await tree.select(find('stash@{0}'));
    expect(repos.scope()).toEqual({ kind: 'branch', name: 'refs/heads/alpha' });
    expect(repos.detailsSha()).toBe('saved');
    expect(mock.calls.slice(calls).some((call) => call.startsWith('historyPage'))).toBe(false);
  });

  it('keeps a later tag selection when an earlier branch scope finishes loading', async () => {
    let resolve!: (commits: Commit[]) => void;
    mock.historyPage = () =>
      new Promise<Commit[]>((done) => {
        resolve = done;
      });
    const pending = tree.select(find('alpha'));
    await tree.select(find('v1'));
    resolve([commit('alpha')]);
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

  it('holds refresh while a row menu is open and closes an outside hover pane after the menu', async () => {
    vi.useFakeTimers();
    const sync = TestBed.inject(ViewSync);
    const menus = TestBed.inject(MenuStore);
    await sync.start();
    tree.enterPointer();
    await vi.advanceTimersByTimeAsync(400);
    await tree.menu(find('alpha'), { x: 1, y: 1 });
    tree.leavePointer();
    mock.calls = [];
    mock.emitRepoChanged({ root: ROOT, changes: { ...NO_CHANGES, refs: true } });
    await vi.advanceTimersByTimeAsync(300);
    expect(mock.calls.filter((call) => call === 'branchTree')).toHaveLength(0);
    expect(tree.visible()).toBe(true);
    menus.close();
    await settle();
    expect(mock.calls.filter((call) => call === 'branchTree')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(tree.visible()).toBe(false);
  });

  it('moves focus without selecting, expands/collapses, filters fuzzily, then Escape clears and closes', async () => {
    tree.show();
    tree.key('Home');
    tree.key('ArrowDown');
    expect(tree.active()).toBe(find('alpha').id);
    expect(repos.scope()).toEqual({ kind: 'head' });
    tree.key('ArrowUp');
    tree.key('ArrowLeft');
    expect(tree.rows().map((row) => row.node.label)).toEqual([
      'Local',
      'Remotes',
      'Tags',
      'Stashes',
    ]);
    tree.key('ArrowRight');
    tree.key('ArrowRight');
    expect(tree.active()).toBe(find('alpha').id);
    tree.setQuery('ofx');
    expect(tree.rows().map((row) => row.node.label)).toEqual(['Remotes', 'origin', 'feature', 'x']);
    tree.key(' ');
    await settle();
    expect(repos.scope()).toEqual({ kind: 'branch', name: 'refs/remotes/origin/feature/x' });
    tree.key('Escape');
    expect(tree.query()).toBe('');
    expect(tree.visible()).toBe(true);
    tree.key('Escape');
    expect(tree.visible()).toBe(false);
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
    expect(repos.scope().kind).toBe('branch');
  });

  it('shows UI entries and user actions while omitting local-only built-ins on remote rows', async () => {
    mock.placed.branch = [
      'switch-branch',
      'rename-branch',
      'delete-branch',
      'force-delete-branch',
      'merge-branch',
    ].map((id) => placedAction({ id: `builtin.${id}` }));
    mock.placed.branch.push(placedAction({ id: 'my-switch', layer: 'user' }));
    await tree.menu(find('origin/feature/x'), { x: 1, y: 2 });
    const menu = TestBed.inject(MenuStore).menu()!;
    expect(menu.selection).toEqual({ kind: 'branch', branch: 'origin/feature/x' });
    expect(menu.entries.map((entry) => entry.label)).toEqual(['Check out as…', 'Pin']);
    expect(menu.actions!.map((action) => action.id)).toEqual(['builtin.merge-branch', 'my-switch']);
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
});
