import { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';

import { CommitDetails, PlacedAction } from '../commands/commands';
import {
  MockCommands,
  configView,
  placedAction,
  provideMockCommands,
} from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';
import { CommitDetailsPane } from './commit-details';

const REPO = { root: 'C:/code/app', gitDir: 'C:/code/app/.git', commonDir: 'C:/code/app/.git' };
const signature = { name: 'Author', email: 'a@example.com', time: 0 };
const COMMIT: CommitDetails = {
  sha: 'abc',
  subject: 'Selected commit',
  message: 'Selected commit',
  parents: [],
  refs: [],
  files: [],
  author: signature,
  committer: signature,
};
const ACTION = placedAction({
  id: 'revert',
  label: 'Revert',
  places: ['commit'],
  resolved: "git revert 'abc'",
});

describe('commit details actions', () => {
  let mock: MockCommands;
  let fixture: ComponentFixture<CommitDetailsPane>;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function buttons(): HTMLButtonElement[] {
    return [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('nav button'),
    ];
  }

  beforeEach(async () => {
    mock = new MockCommands();
    mock.placed.commit = [ACTION];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    TestBed.inject(RepoStore).repo.set(REPO);
    await TestBed.inject(ConfigStore).start();
    fixture = TestBed.createComponent(CommitDetailsPane);
    fixture.componentRef.setInput('details', COMMIT);
    await settle();
  });

  it('starts commit actions for the displayed commit even after a file is selected', async () => {
    TestBed.inject(CurrentSelection).set({ kind: 'files', files: ['other.txt'], sha: 'xyz' });
    buttons()[0].click();
    await settle();
    expect(mock.started).toEqual([
      { place: 'commit', id: 'revert', selection: { kind: 'commits', shas: ['abc'] }, values: {} },
    ]);
    expect(mock.calls).toContain('placeActions commit abc');
  });

  it.each([
    ['confirmation', { confirm: { kind: 'yes' } }, 'confirm'],
    [
      'inputs',
      {
        inputs: [{ name: 'name', title: 'Name', type: 'text', default: null }],
        confirm: { kind: 'yes' },
      },
      'inputs',
    ],
  ] as const)(
    'uses the shared %s dialog without starting a second launch flow',
    async (_label, changes, kind) => {
      mock.placed.commit = [{ ...ACTION, ...changes } as PlacedAction];
      fixture.componentRef.setInput('details', { ...COMMIT, sha: 'def' });
      await settle();
      buttons()[0].click();
      await settle();
      expect(TestBed.inject(ActionStarter).dialog()?.kind).toBe(kind);
      expect(mock.started).toEqual([]);
    },
  );

  it('shows the backend trust reason and blocks a greyed action', async () => {
    mock.placed.commit = [{ ...ACTION, untrusted: true, greyed: 'Not trusted, review repo file' }];
    fixture.componentRef.setInput('details', { ...COMMIT, sha: 'def' });
    await settle();
    expect(buttons()[0].getAttribute('aria-description')).toContain(
      'Not trusted, review repo file',
    );
    expect(buttons()[0].textContent).toContain('repo');
    expect(buttons()[0].getAttribute('aria-disabled')).toBe('true');
    buttons()[0].click();
    expect(mock.started).toEqual([]);
  });

  it('greys the buttons while another run is active', async () => {
    TestBed.inject(RunStore).active.set({
      runId: 1,
      actionId: 'push',
      label: 'Push',
      startedAt: 0,
    });
    await settle();
    expect(buttons()[0].getAttribute('aria-description')).toContain('Push is running');
    buttons()[0].click();
    expect(mock.started).toEqual([]);
  });

  it('follows config changes including AI visibility and drops stale action reads', async () => {
    let finish!: (actions: PlacedAction[]) => void;
    vi.spyOn(mock, 'placeActions').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fixture.componentRef.setInput('details', { ...COMMIT, sha: 'old' });
    fixture.detectChanges();
    mock.placed.commit = [];
    fixture.componentRef.setInput('details', { ...COMMIT, sha: 'new' });
    await settle();
    finish([ACTION]);
    await settle();
    expect(buttons()).toEqual([]);

    mock.placed.commit = [ACTION];
    mock.emitConfig(
      configView({
        actions: [ACTION],
        settings: {
          theme: 'dark',
          aiActions: true,
          timeFormat: 'system',
          graph: true,
          graphWidth: 'per-row',
          collapseMerges: true,
        },
      }),
    );
    await settle();
    expect(buttons()).toHaveLength(1);
    fixture.componentRef.setInput('details', null);
    await settle();
    expect(buttons()).toEqual([]);
  });
});
