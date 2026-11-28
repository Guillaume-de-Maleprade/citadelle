import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { TabStore } from '../tabs/tab-store';
import { RepoSwitcherStore } from './repo-switcher-store';

function repo(root: string) {
  return { root, gitDir: `${root}/.git`, commonDir: `${root}/.git` };
}

describe('RepoSwitcherStore', () => {
  let mock: MockCommands;
  let repos: RepoStore;
  let switcher: RepoSwitcherStore;

  beforeEach(async () => {
    mock = new MockCommands();
    for (const root of ['C:/code/app', 'C:/code/api', 'C:/work/site']) {
      mock.repos.set(root, repo(root));
    }
    mock.recent = [
      { path: 'C:/code/app', missing: false },
      { path: 'C:/code/gone', missing: true },
      { path: 'C:/code/api', missing: false },
      { path: 'C:/work/site', missing: false },
    ];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    switcher = TestBed.inject(RepoSwitcherStore);
    await repos.start();
    mock.calls = [];
  });

  it('reads the recent repos again when it opens', async () => {
    mock.recent = [...mock.recent, { path: 'C:/code/new', missing: false }];

    await switcher.show();

    expect(mock.calls).toEqual(['recentRepos']);
    expect(switcher.picker.items().map((r) => r.path)).toEqual([
      'C:/code/app',
      'C:/code/gone',
      'C:/code/api',
      'C:/work/site',
      'C:/code/new',
    ]);
  });

  it('filters the recent repos fuzzily by path', async () => {
    await switcher.show();

    switcher.picker.setQuery('work');

    expect(switcher.picker.items().map((r) => r.path)).toEqual(['C:/work/site']);
  });

  it('opens the repo chosen with Enter in a new tab', async () => {
    await switcher.show();
    switcher.picker.move(1);
    switcher.picker.move(1);

    await switcher.picker.enter();

    expect(switcher.isOpen()).toBe(false);
    expect(repos.repo()?.root).toBe('C:/code/api');
  });

  it('opens nothing for a missing repo and removes it on request', async () => {
    await switcher.show();

    await switcher.picker.choose({ path: 'C:/code/gone', missing: true });
    expect(mock.calls.filter((call) => call.startsWith('openRepo'))).toEqual([]);
    expect(switcher.isOpen()).toBe(true);

    await switcher.picker.remove('C:/code/gone');
    expect(switcher.picker.items().map((r) => r.path)).not.toContain('C:/code/gone');
  });

  it('Open folder… closes the list and asks for a folder', async () => {
    mock.pickedFolder = 'C:/work/site';
    await switcher.show();

    await switcher.picker.openFolder();

    expect(switcher.isOpen()).toBe(false);
    expect(repos.repo()?.root).toBe('C:/work/site');
  });

  it('lists only the recent repos with no tab', async () => {
    await TestBed.inject(TabStore).open('C:/code/api', 'new');

    await switcher.show();

    expect(switcher.picker.items().map((r) => r.path)).toEqual([
      'C:/code/app',
      'C:/code/gone',
      'C:/work/site',
    ]);
  });
});
