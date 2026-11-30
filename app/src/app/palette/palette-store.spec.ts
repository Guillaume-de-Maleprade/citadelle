import { TestBed } from '@angular/core/testing';
import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { ConfigStore } from '../config-store';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';
import { CurrentSelection } from '../current-selection';
import { UiCommands } from '../keyboard/ui-commands';
import { PaletteStore } from './palette-store';
import { OperationStore } from '../operation/operation-store';

describe('command palette', () => {
  let mock: MockCommands;
  let palette: PaletteStore;
  beforeEach(async () => {
    mock = new MockCommands();
    mock.repos.set('C:/repo', {
      root: 'C:/repo',
      gitDir: 'C:/repo/.git',
      commonDir: 'C:/repo/.git',
    });
    mock.recent = [{ path: 'C:/repo', missing: false }];
    mock.placed.palette = [placedAction({ id: 'inspect', label: 'Inspect', places: ['palette'] })];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    await TestBed.inject(RepoStore).start();
    await TestBed.inject(RepoStore).openPath('C:/repo');
    await TestBed.inject(ConfigStore).start();
    palette = TestBed.inject(PaletteStore);
  });
  it('runs against the selection captured when opened and closes before asking for inputs', async () => {
    const selection = TestBed.inject(CurrentSelection);
    selection.set({ kind: 'files', files: ['a.ts'], sha: 'abcdefg123' });
    mock.placed.palette = [
      placedAction({
        id: 'ask',
        label: 'Ask',
        places: ['palette'],
        inputs: [{ type: 'text', name: 'name', title: null, default: null }],
      }),
    ];
    await palette.show();
    selection.set({ kind: 'branch', branch: 'other' });
    expect(palette.header()).toBe('file · a.ts in abcdefg');
    await palette.choose(palette.items().find((row) => row.id === 'action:ask')!);
    expect(palette.isOpen()).toBe(false);
    const starter = TestBed.inject(ActionStarter);
    expect(starter.dialog()?.title).toBe('Ask');
    expect(palette.recents()).not.toContain('action:ask');
    await starter.confirm();
    expect(palette.recents()[0]).toBe('action:ask');
    expect(mock.started[0].selection).toEqual({
      kind: 'files',
      files: ['a.ts'],
      sha: 'abcdefg123',
    });
  });
  it('rechecks greying if a row was read before another run started', async () => {
    await palette.show();
    // The action is initially available, then becomes busy before activation.
    TestBed.inject(RepoStore).counts.set({ unstaged: 1, staged: 0 });
    const available = palette.items().find((row) => row.id === 'ui:stage-all')!;
    TestBed.inject(RunStore).running.set(
      new Map([
        [
          TestBed.inject(RepoStore).repo()?.root ?? '',
          { runId: 1, actionId: 'x', label: 'Fetch', startedAt: 0 },
        ],
      ]),
    );
    await palette.choose(available);
    expect(palette.isOpen()).toBe(true);
    expect(mock.calls).not.toContain('stageAll');
  });
  it('shows nested branch/repo pickers in the same palette and Backspace returns only from an empty query', async () => {
    mock.branches = ['main', 'feature/x'];
    await palette.show();
    await palette.choose(palette.items().find((row) => row.id === 'ui:switch-branch')!);
    expect(palette.mode()).toBe('branches');
    expect(palette.items().map((row) => row.label)).toEqual(['feature/x', 'main']);
    palette.setQuery('feat');
    expect(palette.back()).toBe(false);
    palette.setQuery('');
    expect(palette.back()).toBe(true);
    expect(palette.mode()).toBe('commands');
    await palette.choose(palette.items().find((row) => row.id === 'ui:switch-repo')!);
    expect(palette.mode()).toBe('repos');
    expect(palette.items().map((row) => row.label)).toContain('Open folder…');
  });
  it('keeps five unique session recents and runnable rows before greyed-out rows', async () => {
    const ui = TestBed.inject(UiCommands);
    ui.operationCommands.set(
      Array.from({ length: 6 }, (_, i) => ({
        id: `op-${i}`,
        label: `Op ${i}`,
        description: null,
        shortcut: null,
        greyed: null,
        run: () => {},
      })),
    );
    for (let i = 0; i < 6; i++) {
      await palette.show();
      await palette.choose(palette.items().find((row) => row.id === `ui:op-${i}`)!);
    }
    await palette.show();
    expect(palette.recents()).toEqual(['ui:op-5', 'ui:op-4', 'ui:op-3', 'ui:op-2', 'ui:op-1']);
    expect(palette.items()[0].id).toBe('ui:op-5');
    TestBed.inject(RunStore).running.set(
      new Map([
        [
          TestBed.inject(RepoStore).repo()?.root ?? '',
          { runId: 1, actionId: 'x', label: 'Fetch', startedAt: 0 },
        ],
      ]),
    );
    expect(palette.items().findIndex((row) => row.id === 'action:inspect')).toBeGreaterThan(
      palette.items().findIndex((row) => row.id === 'ui:run-log'),
    );
  });
  it('routes every UI command, including dialog and operation seams', async () => {
    const ui = TestBed.inject(UiCommands);
    ui.operationCommands.set([
      {
        id: 'continue-rebase',
        label: 'Continue rebase',
        description: null,
        shortcut: null,
        greyed: 'Resolve conflicts first',
        run: () => {
          throw Error('must not run');
        },
      },
    ]);
    await palette.show();
    const labels = palette.items().map((row) => row.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Refresh',
        'Switch branch',
        'Open repo in new tab',
        'Open actions list',
        'Open Run log',
        'Open settings',
        'Toggle theme',
        'Turn AI actions on',
        'Stage all',
        'Unstage all',
        'Commit',
        'Focus branch tree',
        'Focus history',
        'Focus details',
        'Focus commit box',
        'Continue rebase',
      ]),
    );
    await palette.choose(palette.items().find((row) => row.id === 'ui:continue-rebase')!);
    expect(palette.isOpen()).toBe(true);
    await palette.choose(palette.items().find((row) => row.id === 'ui:settings')!);
    expect(mock.calls).toContain('openSettingsWindow');
  });
  it('uses the integrated operation commands, conflict greying and shared Abort confirmation', async () => {
    mock.operationInProgress = {
      kind: 'rebase',
      branch: 'feature',
      onto: 'main',
      commit: null,
      step: { current: 1, total: 3 },
      canSkip: true,
      message: null,
      stoppedAt: null,
    };
    // The repo opens again with the operation going.
    await TestBed.inject(RepoStore).openPath('C:/repo');
    await new Promise((resolve) => setTimeout(resolve));
    await palette.show();
    expect(palette.items().map((row) => row.label)).toEqual(
      expect.arrayContaining(['Continue rebase', 'Abort rebase', 'Skip rebase']),
    );
    const operations = TestBed.inject(OperationStore);
    await palette.choose(palette.items().find((row) => row.id === 'ui:operation.abort')!);
    expect(operations.armed()).toBe('abort');
    expect(mock.calls.some((call) => call.startsWith('startOperationRun'))).toBe(false);
    await palette.show();
    await palette.choose(palette.items().find((row) => row.id === 'ui:operation.abort')!);
    expect(mock.calls).toContain('startOperationRun 1 abort');
  });
});
