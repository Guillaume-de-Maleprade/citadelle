import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { BranchSwitcherStore } from './branch-switcher-store';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };

describe('BranchSwitcherStore', () => {
  let mock: MockCommands;
  let repos: RepoStore;
  let switcher: BranchSwitcherStore;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/code/app', REPO);
    mock.recent = [{ path: 'C:/code/app', missing: false }];
    mock.branches = ['feature/login', 'fix-typo', 'main'];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    switcher = TestBed.inject(BranchSwitcherStore);
    await repos.start();
    mock.calls = [];
  });

  it('shows the current branch, or the commit a detached HEAD is at', async () => {
    expect(switcher.label()).toBe('main');

    mock.head = { kind: 'detached', sha: 'a1b2c3d' };
    await repos.refreshHead();

    expect(switcher.label()).toBe('Detached at a1b2c3d');
    expect(switcher.detached()).toBe(true);
  });

  it('lists the local branches with the current one marked and active', async () => {
    await switcher.show();

    expect(switcher.isOpen()).toBe(true);
    expect(switcher.items()).toEqual(['feature/login', 'fix-typo', 'main']);
    expect(switcher.current()).toBe('main');
    expect(switcher.active()).toBe(2);
  });

  it('keeps the branch list open but locks checkout during an operation', async () => {
    mock.operationInProgress = {
      kind: 'rebase',
      branch: 'feature/login',
      onto: 'main',
      commit: null,
      step: { current: 1, total: 3 },
      canSkip: true,
      message: 'feat1',
      stoppedAt: null,
    };
    TestBed.tick();
    await Promise.resolve();
    await switcher.show();

    expect(switcher.label()).toBe('Rebasing feature/login');
    expect(switcher.checkoutBlocked()).toBe(true);
    await switcher.enter();
    await switcher.checkout('fix-typo');
    expect(switcher.isOpen()).toBe(true);
    expect(mock.calls.some((call) => call.startsWith('switchBranch'))).toBe(false);
  });

  it('filters the branches fuzzily', async () => {
    await switcher.show();

    switcher.setQuery('fty');

    expect(switcher.items()).toEqual(['fix-typo']);
    expect(switcher.active()).toBe(0);
  });

  it('checks out the branch chosen with Enter, then reads HEAD and the history again', async () => {
    await switcher.show();
    switcher.move(-1);
    expect(switcher.active()).toBe(1);

    await switcher.enter();

    expect(switcher.isOpen()).toBe(false);
    expect(mock.calls).toContain('switchBranch fix-typo');
    expect(repos.head()).toEqual({ kind: 'branch', name: 'fix-typo' });
    expect(mock.calls).toContain('historyPage head 0');
  });

  it("shows git's message as a sticky toast when the switch is refused", async () => {
    mock.switchError =
      'error: Your local changes to the following files would be overwritten by checkout';
    await switcher.show();

    await switcher.checkout('feature/login');

    const toast = TestBed.inject(RunStore).toasts().at(-1);
    expect(toast).toMatchObject({ kind: 'failure', title: 'Switch branch failed' });
    expect(TestBed.inject(RunStore).log().at(-1)?.lines[0].text).toContain(
      'would be overwritten by checkout',
    );
    expect(repos.head()).toEqual({ kind: 'branch', name: 'main' });
  });

  it('does nothing when the current branch is chosen', async () => {
    await switcher.show();

    await switcher.checkout('main');

    expect(switcher.isOpen()).toBe(false);
    expect(mock.calls.filter((call) => call.startsWith('switchBranch'))).toEqual([]);
  });

  it('opens nothing without a repo', async () => {
    repos.repo.set(null);

    await switcher.show();

    expect(switcher.isOpen()).toBe(false);
  });

  it('keeps the branch when an action is running', async () => {
    TestBed.inject(RunStore).active.set({
      runId: 1,
      actionId: 'fetch',
      label: 'Fetch',
      startedAt: 0,
    });

    await switcher.checkout('feature/login');

    expect(mock.calls).not.toContain('switchBranch feature/login');
    expect(repos.head()).toEqual({ kind: 'branch', name: 'main' });
  });

  it('ignores another checkout while one is in progress', async () => {
    let complete!: () => void;
    const pending = new Promise<void>((resolve) => {
      complete = resolve;
    });
    mock.switchBranch = async (branch) => {
      mock.calls.push(`switchBranch ${branch}`);
      return pending;
    };

    const first = switcher.checkout('feature/login');
    expect(switcher.checkoutBlocked()).toBe(true);
    await switcher.checkout('fix-typo');
    expect(mock.calls.filter((call) => call.startsWith('switchBranch'))).toEqual([
      'switchBranch feature/login',
    ]);
    complete();
    await first;

    expect(switcher.checkoutBlocked()).toBe(false);
  });

  it('cannot choose a stale branch while the new list is loading', async () => {
    await switcher.show();
    switcher.close();
    let complete!: (branches: string[]) => void;
    mock.localBranches = () =>
      new Promise((resolve) => {
        complete = resolve;
      });

    const opening = switcher.show();
    expect(switcher.items()).toEqual([]);
    await switcher.enter();
    expect(mock.calls.some((call) => call.startsWith('switchBranch'))).toBe(false);
    complete(['main']);
    await opening;
    expect(switcher.items()).toEqual(['main']);
  });
});
