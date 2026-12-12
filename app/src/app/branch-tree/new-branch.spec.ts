import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TreeRef } from '../commands/commands';
import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { MenuStore } from '../menus/menu-store';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';
import { BranchTree } from './branch-tree';
import { BranchTreeStore, TreeNode } from './branch-tree-store';

const ROOT = 'C:/code/app';
const NEW_BRANCH = placedAction({
  id: 'builtin.new-branch',
  label: 'New branch',
  command: 'git switch -c ${name}',
  places: ['palette'],
  inputs: [{ name: 'name', title: 'Branch name', type: 'text', default: null }],
  resolved: "git switch -c ''",
});
const ref = (name: string, kind: TreeRef['kind'] = 'local', current = false): TreeRef => ({
  kind,
  name,
  fullName: `refs/${kind === 'local' ? 'heads' : 'remotes'}/${name}`,
  sha: name,
  current,
  ahead: 0,
  behind: 0,
});

/** New branch from the branch tree: the LOCAL `+` and a local folder's menu (#289). */
describe('New branch in the branch tree', () => {
  let mock: MockCommands;
  let repos: RepoStore;
  let tree: BranchTreeStore;
  const settle = async () => {
    TestBed.tick();
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set(ROOT, { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` });
    mock.tree.refs = [
      ref('main', 'local', true),
      ref('feature/a'),
      ref('feature/z'),
      ref('feature/ui/b'),
      ref('origin/feature/x', 'remote'),
    ];
    mock.placed.palette = [NEW_BRANCH];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    tree = TestBed.inject(BranchTreeStore);
    await repos.start();
    await TestBed.inject(ConfigStore).start();
    await repos.openPath(ROOT);
    await settle();
  });

  describe('the store', () => {
    const folder = (id: string): TreeNode => {
      const visit = (nodes: TreeNode[]): TreeNode | undefined =>
        nodes.find((node) => node.id === id) ??
        nodes.map((node) => visit(node.children)).find(Boolean);
      return visit(tree.tree())!;
    };

    it('opens the New branch dialog with an empty name', async () => {
      await tree.newBranch.start();

      const dialog = TestBed.inject(ActionStarter).dialog();
      expect(dialog?.title).toBe('New branch');
      expect(dialog?.values).toEqual({ name: '' });
    });

    it('offers New branch on a local folder, its path typed; a remote folder has none', async () => {
      const menus = TestBed.inject(MenuStore);
      await tree.menu(folder('local/folder/feature'), { x: 0, y: 0 });
      const menu = menus.menu()!;
      expect(menu.entries.map((entry) => entry.label)).toEqual(['New branch']);
      expect(menu.actions).toEqual([]);

      menus.chooseEntry(menu.entries[0]);
      await settle();
      expect(TestBed.inject(ActionStarter).dialog()?.values).toEqual({ name: 'feature/' });

      TestBed.inject(ActionStarter).cancel();
      await tree.menu(folder('local/folder/feature/ui'), { x: 0, y: 0 });
      menus.chooseEntry(menus.menu()!.entries[0]);
      await settle();
      expect(TestBed.inject(ActionStarter).dialog()?.values).toEqual({ name: 'feature/ui/' });

      TestBed.inject(ActionStarter).cancel();
      menus.close();
      await tree.menu(folder('remotes/folder/origin'), { x: 0, y: 0 });
      expect(menus.menu()).toBeNull();
    });

    it('greys the folder entry with the reason of the run going', async () => {
      const runs = TestBed.inject(RunStore);
      await runs.run(placedAction({ id: 'fetch', label: 'Fetch' }));
      expect(tree.newBranch.reason()).toBe('Fetch is running');

      await tree.menu(folder('local/folder/feature'), { x: 0, y: 0 });
      expect(TestBed.inject(MenuStore).menu()!.entries[0].greyed?.()).toBe('Fetch is running');
    });

    it('offers neither when the config has no builtin.new-branch', async () => {
      mock.placed.palette = [];
      mock.emitConfig(configView());
      await settle();

      expect(tree.newBranch.action()).toBeNull();
      await tree.menu(folder('local/folder/feature'), { x: 0, y: 0 });
      expect(TestBed.inject(MenuStore).menu()).toBeNull();
    });

    it.each([
      ['main', ''],
      ['feat', 'feat'],
      ['', ''],
    ])('reveals the new branch after success with filter "%s"', async (query, remaining) => {
      tree.setQuery(query);
      const runs = TestBed.inject(RunStore);
      await runs.start();
      const starter = TestBed.inject(ActionStarter);
      await tree.newBranch.start();
      await starter.setValue('name', 'feat/x');
      await starter.confirm();
      const runId = runs.active()!.runId;
      mock.tree = { ...mock.tree, refs: [...mock.tree.refs, ref('feat/x')] };

      mock.emitRunEnded({
        runId,
        outcome: { kind: 'exited', code: 0 },
        durationMs: 10,
        stderrTail: [],
        hint: null,
        indexLockLeft: false,
        message: null,
      });
      await settle();

      expect(tree.query()).toBe(remaining);
      expect(tree.rows().some((row) => row.node.id === tree.selected())).toBe(true);
      expect(tree.active()).toBe('local/refs/heads/feat/x');
      expect(tree.selected()).toBe('local/refs/heads/feat/x');
      expect(tree.expanded().has('local/folder/feat')).toBe(true);
    });

    it('leaves the active row alone after a failed run', async () => {
      const runs = TestBed.inject(RunStore);
      await runs.start();
      const starter = TestBed.inject(ActionStarter);
      await tree.newBranch.start();
      await starter.setValue('name', 'feat/x');
      await starter.confirm();
      const before = tree.active();
      mock.tree.refs = [...mock.tree.refs, ref('feat/x')];

      mock.emitRunEnded({
        runId: runs.active()!.runId,
        outcome: { kind: 'exited', code: 128 },
        durationMs: 10,
        stderrTail: [],
        hint: null,
        indexLockLeft: false,
        message: null,
      });
      await settle();

      expect(tree.active()).toBe(before);
      expect(tree.expanded().has('local/folder/feat')).toBe(false);
    });
  });

  describe('the LOCAL section button', () => {
    let fixture: ComponentFixture<BranchTree>;
    const render = async () => {
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
    };
    const plus = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        '[data-node="local"] button[aria-label="New branch"]',
      );

    beforeEach(async () => {
      fixture = TestBed.createComponent(BranchTree);
      await render();
    });

    it('opens the New branch dialog with an empty name', async () => {
      plus()!.click();
      await render();

      const dialog = TestBed.inject(ActionStarter).dialog();
      expect(dialog?.title).toBe('New branch');
      expect(dialog?.values).toEqual({ name: '' });
    });

    it('is greyed while a run goes, and a click does nothing', async () => {
      await TestBed.inject(RunStore).run(placedAction({ id: 'fetch', label: 'Fetch' }));
      await render();

      expect(plus()!.getAttribute('aria-disabled')).toBe('true');
      plus()!.click();
      await render();
      expect(TestBed.inject(ActionStarter).dialog()).toBeNull();
    });

    it('does not show when the config has no builtin.new-branch', async () => {
      mock.placed.palette = [];
      mock.emitConfig(configView());
      await render();

      expect(plus()).toBeNull();
    });
  });
});
