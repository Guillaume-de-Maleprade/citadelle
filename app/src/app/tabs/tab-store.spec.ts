import { TestBed } from '@angular/core/testing';

import { Commit } from '../commands/commands';
import { MockCommands, configView, provideMockCommands } from '../commands/mock-commands';
import { DEFAULT_SETTINGS } from '../commands/settings-types';
import { ConfigStore } from '../config-store';
import { click } from '../history-list/history-selection';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { TabStore } from './tab-store';

function repo(name: string, common = name) {
  return {
    root: `C:/code/${name}`,
    gitDir: `C:/code/${name}/.git`,
    commonDir: `C:/code/${common}/.git`,
  };
}

/** The mock answers on microtasks: one macrotask lets a chain of them finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('TabStore', () => {
  let mock: MockCommands;
  let tabs: TabStore;
  let repos: RepoStore;

  beforeEach(() => {
    mock = new MockCommands();
    for (const name of ['a', 'b']) mock.repos.set(`C:/code/${name}`, repo(name));
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    tabs = TestBed.inject(TabStore);
    repos = TestBed.inject(RepoStore);
  });

  const paths = () => tabs.row().tabs.map((tab) => tab.path);

  it('opens one empty tab and no repo when no tabs were saved', async () => {
    await tabs.start();

    expect(paths()).toEqual([null]);
    expect(repos.repo()).toBeNull();
    expect(mock.calls).toContain('closeRepo');
  });

  it('restores the saved tabs, watching each repo and showing the saved shown tab', async () => {
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a', group: 1 },
        { path: 'C:/code/b', group: null },
      ],
      groups: [{ id: 1, name: 'Work', color: 'blue', collapsed: false }],
      shown: 1,
    };

    await tabs.start();

    expect(paths()).toEqual(['C:/code/a', 'C:/code/b']);
    expect(tabs.row().groups[0].name).toBe('Work');
    expect(mock.calls).toEqual(
      expect.arrayContaining(['watchRepo C:/code/a', 'watchRepo C:/code/b']),
    );
    expect(repos.repo()?.root).toBe('C:/code/b');
  });

  it('marks a tab whose folder is gone as missing', async () => {
    mock.tabs = { tabs: [{ path: 'C:/code/gone', group: null }], groups: [], shown: 0 };

    await tabs.start();

    expect(tabs.missing().has(tabs.row().shown)).toBe(true);
    expect(repos.repo()).toBeNull();
  });

  it('opens the path the app was started on in a new tab', async () => {
    mock.tabs = { tabs: [{ path: 'C:/code/a', group: null }], groups: [], shown: 0 };
    mock.launch = 'C:/code/b';

    await tabs.start();

    expect(paths()).toEqual(['C:/code/a', 'C:/code/b']);
    expect(repos.repo()?.root).toBe('C:/code/b');
    expect(mock.calls).not.toContain('openRepo C:/code/a');
  });

  it('opens the path the app was started on when its tab is already the shown one', async () => {
    mock.tabs = { tabs: [{ path: 'C:/code/a', group: null }], groups: [], shown: 0 };
    mock.launch = 'C:/code/a';

    await tabs.start();

    expect(paths()).toEqual(['C:/code/a']);
    expect(repos.repo()?.root).toBe('C:/code/a');
  });

  it('opens the shown tab at startup even after an earlier toast', async () => {
    mock.tabs = { tabs: [{ path: 'C:/code/a', group: null }], groups: [], shown: 0 };
    mock.launch = 'C:/code/a';
    mock.recentRepos = () => Promise.reject('recent repos unreadable');

    await tabs.start();

    expect(repos.repo()?.root).toBe('C:/code/a');
  });

  it('fills the shown empty tab, then opens the next repo in a new tab', async () => {
    await tabs.start();

    await tabs.open('C:/code/a', 'current');
    await tabs.open('C:/code/b', 'new');

    expect(paths()).toEqual(['C:/code/a', 'C:/code/b']);
    expect(repos.repo()?.root).toBe('C:/code/b');
    TestBed.tick();
    await settle();
    expect(mock.tabs.tabs.map((tab) => tab.path)).toEqual(['C:/code/a', 'C:/code/b']);
    expect(mock.tabs.shown).toBe(1);
  });

  it('opens a worktree of the shown repo in its own tab (#172)', async () => {
    mock.repos.set('C:/code/a-wt', repo('a-wt', 'a'));
    mock.tabs = { tabs: [{ path: 'C:/code/a', group: null }], groups: [], shown: 0 };
    await tabs.start();

    await tabs.open('C:/code/a-wt', 'new');

    expect(paths()).toEqual(['C:/code/a', 'C:/code/a-wt']);
    expect(repos.repo()?.root).toBe('C:/code/a-wt');
    expect(mock.calls).not.toContain('unwatchRepo C:/code/a-wt');
    expect(tabs.tooltipOf(tabs.row().tabs[1])).toBe('C:/code/a-wt · worktree of a');
    expect(tabs.tooltipOf(tabs.row().tabs[0])).toBe('C:/code/a');
  });

  it("focuses a working tree's tab when it opens again", async () => {
    mock.repos.set('C:/code/a-wt', repo('a-wt', 'a'));
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a-wt', group: null },
        { path: 'C:/code/b', group: null },
      ],
      groups: [],
      shown: 1,
    };
    await tabs.start();

    await tabs.open('C:/code/a-wt', 'new');

    expect(paths()).toEqual(['C:/code/a-wt', 'C:/code/b']);
    expect(repos.repo()?.root).toBe('C:/code/a-wt');
  });

  it("groups a worktree's tab with its repo's ungrouped tab, named after the repo", async () => {
    mock.repos.set('C:/code/a-wt', repo('a-wt', 'a'));
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a', group: null },
        { path: 'C:/code/b', group: null },
      ],
      groups: [{ id: 1, name: 'Other', color: 'purple', collapsed: false }],
      shown: 0,
    };
    await tabs.start();

    await tabs.open('C:/code/a-wt', 'new');

    expect(paths()).toEqual(['C:/code/a', 'C:/code/a-wt', 'C:/code/b']);
    const [a, wt] = tabs.row().tabs;
    const group = tabs.row().groups.find((g) => g.id === a.group);
    expect(group).toMatchObject({ name: 'a', color: 'purple', collapsed: false });
    expect(wt.group).toBe(a.group);
    expect(repos.repo()?.root).toBe('C:/code/a-wt');
  });

  it("names a worktree's new group after the repo in the next unused color", async () => {
    mock.repos.set('C:/code/a-wt', repo('a-wt', 'a'));
    mock.tabs = {
      tabs: [
        { path: 'C:/code/b', group: 1 },
        { path: 'C:/code/a', group: null },
      ],
      groups: [{ id: 1, name: 'Work', color: 'purple', collapsed: false }],
      shown: 1,
    };
    await tabs.start();

    await tabs.open('C:/code/a-wt', 'new');

    const groups = tabs.row().groups;
    expect(groups.map((g) => [g.name, g.color])).toEqual([
      ['Work', 'purple'],
      ['a', 'blue'],
    ]);
  });

  it("puts a worktree's tab in the group its repo's tab is in, even a mixed one", async () => {
    mock.repos.set('C:/code/a-wt', repo('a-wt', 'a'));
    mock.tabs = {
      tabs: [
        { path: 'C:/code/b', group: 1 },
        { path: 'C:/code/a', group: 1 },
        { path: 'C:/code/c', group: null },
      ],
      groups: [{ id: 1, name: 'Work', color: 'blue', collapsed: false }],
      shown: 0,
    };
    await tabs.start();

    await tabs.open('C:/code/a-wt', 'new');

    expect(paths()).toEqual(['C:/code/b', 'C:/code/a', 'C:/code/a-wt', 'C:/code/c']);
    expect(tabs.row().tabs[2].group).toBe(1);
    expect(tabs.row().groups).toHaveLength(1);
  });

  it("leaves a worktree's tab ungrouped when no other tab of its repo is open", async () => {
    mock.repos.set('C:/code/a-wt', repo('a-wt', 'a'));
    mock.tabs = { tabs: [{ path: 'C:/code/b', group: null }], groups: [], shown: 0 };
    await tabs.start();

    await tabs.open('C:/code/a-wt', 'new');

    expect(tabs.row().tabs.map((tab) => tab.group)).toEqual([null, null]);
    expect(tabs.row().groups).toEqual([]);
  });

  it("leaves a worktree's tab standalone at the end with Group worktree tabs off", async () => {
    mock.repos.set('C:/code/a-wt', repo('a-wt', 'a'));
    mock.config = configView({ settings: { ...DEFAULT_SETTINGS, groupWorktreeTabs: false } });
    await TestBed.inject(ConfigStore).start();
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a', group: 1 },
        { path: 'C:/code/b', group: null },
      ],
      groups: [{ id: 1, name: 'Work', color: 'blue', collapsed: false }],
      shown: 0,
    };
    await tabs.start();

    await tabs.open('C:/code/a-wt', 'new');

    expect(paths()).toEqual(['C:/code/a', 'C:/code/b', 'C:/code/a-wt']);
    expect(tabs.row().tabs[2].group).toBeNull();
  });

  it('only marks a background tab as changed, and reads it fresh when shown', async () => {
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a', group: null },
        { path: 'C:/code/b', group: null },
      ],
      groups: [],
      shown: 0,
    };
    await TestBed.inject(ViewSync).start();
    await tabs.start();
    const [a, b] = tabs.row().tabs.map((tab) => tab.id);
    mock.calls = [];

    mock.emitRepoChanged({ root: 'C:/code/b', changes: { overflow: true } as never });

    expect(tabs.changed().has(b)).toBe(true);
    expect(mock.calls).toEqual([]);

    await tabs.show(b);

    expect(tabs.changed().has(b)).toBe(false);
    expect(repos.repo()?.root).toBe('C:/code/b');
    await tabs.show(a);
    expect(repos.repo()?.root).toBe('C:/code/a');
  });

  it('asks before closing a tab with a run going, then stops the run', async () => {
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a', group: null },
        { path: 'C:/code/b', group: null },
      ],
      groups: [],
      shown: 0,
    };
    await tabs.start();
    TestBed.inject(RunStore).running.set(
      new Map([['C:/code/a', { runId: 1, actionId: 'fetch', label: 'Fetch', startedAt: 0 }]]),
    );
    const a = tabs.row().shown;

    await tabs.close(a);

    expect(tabs.pendingClose()).toEqual({ ids: [a], label: 'Fetch' });
    expect(paths()).toEqual(['C:/code/a', 'C:/code/b']);

    await tabs.confirmClose();
    await settle();

    expect(mock.calls).toEqual(
      expect.arrayContaining(['cancelRun C:/code/a', 'unwatchRepo C:/code/a']),
    );
    expect(paths()).toEqual(['C:/code/b']);
    expect(repos.repo()?.root).toBe('C:/code/b');
  });

  it('leaves one empty tab after the last one closes', async () => {
    mock.tabs = { tabs: [{ path: 'C:/code/a', group: null }], groups: [], shown: 0 };
    await tabs.start();

    await tabs.close(tabs.row().shown);

    expect(paths()).toEqual([null]);
    expect(repos.repo()).toBeNull();
  });

  it('fills the empty tab with the path the app was started on when no tabs were saved', async () => {
    mock.launch = 'C:/code/a';

    await tabs.start();

    expect(paths()).toEqual(['C:/code/a']);
    expect(repos.repo()?.root).toBe('C:/code/a');
  });

  it('shows a toast and opens no tab when the path it was started on is not a repo', async () => {
    mock.launch = 'C:/code/unrepo';

    await tabs.start();

    expect(paths()).toEqual([null]);
    expect(repos.toast()).toBe('Not a Git repo: C:/code/unrepo');
  });

  it('opens the path a later `citadelle <path>` forwards in a tab (spec §28.2)', async () => {
    mock.tabs = { tabs: [{ path: 'C:/code/a', group: null }], groups: [], shown: 0 };
    await tabs.start();

    mock.emitOpenPath('C:/code/b');
    await settle();

    expect(paths()).toEqual(['C:/code/a', 'C:/code/b']);
    expect(repos.repo()?.root).toBe('C:/code/b');
  });

  it('opens nothing when the folder picker is cancelled', async () => {
    await tabs.start();
    mock.pickedFolder = null;

    await tabs.openFolder('current');

    expect(paths()).toEqual([null]);
    expect(mock.calls).toContain('pickFolder');
  });

  it('gives a tab back its selection when it shows again', async () => {
    const commit = (n: number): Commit => ({
      sha: `${n}`.padStart(40, '0'),
      subject: `commit ${n}`,
      authorName: 'Ada',
      authorTime: n,
      parents: [],
      refs: [],
      head: false,
      files: 0,
    });
    mock.history = [commit(1), commit(2), commit(3)];
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a', group: null },
        { path: 'C:/code/b', group: null },
      ],
      groups: [],
      shown: 0,
    };
    await tabs.start();
    const [a, b] = tabs.row().tabs.map((tab) => tab.id);
    await repos.select(click(2));

    await tabs.show(b);
    expect(repos.selectedShas()).toEqual([]);
    await tabs.show(a);

    expect(repos.selectedShas()).toEqual([commit(3).sha]);
  });

  it('shows a kept tab at once as it was, then refreshes it quietly', async () => {
    const commit = (n: number): Commit => ({
      sha: `${n}`.padStart(40, '0'),
      subject: `commit ${n}`,
      authorName: 'Ada',
      authorTime: n,
      parents: [],
      refs: [],
      head: false,
      files: 0,
    });
    mock.history = [commit(1), commit(2)];
    mock.tabs = {
      tabs: [
        { path: 'C:/code/a', group: null },
        { path: 'C:/code/b', group: null },
      ],
      groups: [],
      shown: 0,
    };
    await TestBed.inject(ViewSync).start();
    await tabs.start();
    const [a, b] = tabs.row().tabs.map((tab) => tab.id);
    await repos.select(click(1));
    await tabs.show(b);
    mock.history = [commit(3), commit(1), commit(2)];

    await tabs.show(a);

    expect(repos.commits().map((c) => c.subject)).toEqual(['commit 1', 'commit 2']);
    expect(repos.selectedShas()).toEqual([commit(2).sha]);
    await settle();
    expect(repos.commits().map((c) => c.subject)).toEqual(['commit 3', 'commit 1', 'commit 2']);
    expect(repos.selectedShas()).toEqual([commit(2).sha]);
  });
});
