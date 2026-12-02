import { TestBed } from '@angular/core/testing';

import { BranchCheckout } from './branch-checkout';
import { MockCommands, provideMockCommands } from './commands/mock-commands';
import { RepoStore } from './repo-store';
import { RunStore } from './runs/run-store';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };

describe('BranchCheckout', () => {
  let mock: MockCommands;
  let repos: RepoStore;
  let checkout: BranchCheckout;

  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/code/app', REPO);
    mock.recent = [{ path: 'C:/code/app', missing: false }];
    mock.branches = ['feature/login', 'fix-typo', 'main'];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    repos = TestBed.inject(RepoStore);
    checkout = TestBed.inject(BranchCheckout);
    await repos.start();
    await repos.openPath('C:/code/app');
    mock.calls = [];
  });

  const switches = () => mock.calls.filter((call) => call.startsWith('switchBranch'));

  it('checks out the branch, then reads HEAD and the history again', async () => {
    await checkout.checkout('fix-typo');
    // The refresh first moves the fingerprint baseline, then reads.
    await new Promise((resolve) => setTimeout(resolve));

    expect(mock.calls).toContain('switchBranch fix-typo');
    expect(repos.head()).toEqual({ kind: 'branch', name: 'fix-typo' });
    expect(mock.calls).toContain('historyPage head 0');
  });

  it('locks checkout during an operation', async () => {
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
    // The repo opens again with the operation going.
    await repos.openPath('C:/code/app');
    await new Promise((resolve) => setTimeout(resolve));

    expect(checkout.blocked()).toBe(true);
    expect(checkout.busyReason()).toBe('Finish or abort the rebase first');
    await checkout.checkout('fix-typo');
    expect(switches()).toEqual([]);
  });

  it("shows git's message as a sticky toast when the switch is refused", async () => {
    mock.switchError =
      'error: Your local changes to the following files would be overwritten by checkout';

    await checkout.checkout('feature/login');

    const toast = TestBed.inject(RunStore).toasts().at(-1);
    expect(toast).toMatchObject({ kind: 'failure', title: 'Switch branch failed' });
    expect(TestBed.inject(RunStore).log().at(-1)?.lines[0].text).toContain(
      'would be overwritten by checkout',
    );
    expect(repos.head()).toEqual({ kind: 'branch', name: 'main' });
  });

  it('does nothing when the current branch is chosen', async () => {
    await checkout.checkout('main');

    expect(switches()).toEqual([]);
  });

  it('keeps the branch when an action is running', async () => {
    TestBed.inject(RunStore).running.set(
      new Map([
        [
          TestBed.inject(RepoStore).repo()?.root ?? '',
          {
            runId: 1,
            actionId: 'fetch',
            label: 'Fetch',
            startedAt: 0,
          },
        ],
      ]),
    );

    expect(checkout.busyReason()).toBe('Fetch is running');
    await checkout.checkout('feature/login');

    expect(switches()).toEqual([]);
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

    const first = checkout.checkout('feature/login');
    expect(checkout.busyReason()).toBe('Switching branch…');
    await checkout.checkout('fix-typo');
    expect(switches()).toEqual(['switchBranch feature/login']);
    complete();
    await first;

    expect(checkout.blocked()).toBe(false);
  });
});
