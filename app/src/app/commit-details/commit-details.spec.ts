import { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';

import { CommitDetails, FileDiff, PlacedAction } from '../commands/commands';
import { DiffCollapse } from '../diff/collapse';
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

  it('shows its refs as the shared ref chips, the checked-out branch marked current', async () => {
    fixture.componentRef.setInput('details', {
      ...COMMIT,
      refs: [
        { kind: 'local', name: 'main', head: true },
        { kind: 'remote', name: 'origin/main' },
        { kind: 'tag', name: 'v1' },
      ],
    });
    await settle();

    const chips = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-ui~="ref-chip"]'),
    ];
    expect(
      chips.map((chip) => [
        chip.textContent!.trim(),
        [...chip.classList].sort(),
        chip.hasAttribute('data-ui-current'),
      ]),
    ).toEqual([
      ['main', ['current', 'local', 'ref-chip'], true],
      ['origin/main', ['ref-chip', 'remote'], false],
      ['v1', ['ref-chip', 'tag'], false],
    ]);
  });

  it('shows no chip for a hidden ref, and no Refs line when none is left', async () => {
    const chips = () =>
      [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-ui~="ref-chip"]')].map(
        (chip) => chip.textContent!.trim(),
      );
    fixture.componentRef.setInput('shownRefs', ['refs/tags/v1']);
    fixture.componentRef.setInput('details', {
      ...COMMIT,
      refs: [
        { kind: 'remote', name: 'origin/main' },
        { kind: 'tag', name: 'v1' },
      ],
    });
    await settle();
    expect(chips()).toEqual(['v1']);

    fixture.componentRef.setInput('details', {
      ...COMMIT,
      refs: [{ kind: 'remote', name: 'origin/main' }],
    });
    await settle();
    expect(chips()).toEqual([]);
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Refs');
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
    TestBed.inject(RunStore).running.set(
      new Map([
        [
          TestBed.inject(RepoStore).repo()?.root ?? '',
          {
            runId: 1,
            actionId: 'push',
            label: 'Push',
            startedAt: 0,
          },
        ],
      ]),
    );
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
          graphGlow: 'selected',
          branchTreePerRepo: false,
          groupWorktreeTabs: true,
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

describe('commit details collapse all', () => {
  const file = (path: string, added: number): FileDiff => ({
    status: 'M',
    path,
    oldPath: null,
    added,
    removed: 0,
    binary: null,
    hunks: [
      { header: '@@ -1 +1 @@', lines: [{ kind: 'added', oldLine: null, newLine: 1, text: 'x' }] },
    ],
  });
  let fixture: ComponentFixture<CommitDetailsPane>;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideMockCommands(new MockCommands()) });
    fixture = TestBed.createComponent(CommitDetailsPane);
    fixture.componentRef.setInput('details', {
      ...COMMIT,
      files: [file('a.rs', 3), file('big.lock', 900)],
    });
    fixture.detectChanges();
    await fixture.whenStable();
  });

  function key(key: string, shiftKey: boolean): void {
    const host = fixture.nativeElement as HTMLElement;
    host.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
    fixture.detectChanges();
  }

  function toggle(): HTMLButtonElement {
    return (fixture.nativeElement as HTMLElement).querySelector('app-collapse-all-toggle button')!;
  }

  it('collapses every file with Shift+Left and expands them all, large ones too, with Shift+Right', () => {
    const collapse = TestBed.inject(DiffCollapse);
    key('ArrowLeft', true);
    expect(collapse.in(null).isCollapsed(file('a.rs', 3))).toBe(true);
    expect(toggle().getAttribute('aria-label')).toBe('Expand all');
    key('ArrowRight', true);
    expect(collapse.in(null).isCollapsed(file('big.lock', 900))).toBe(false);
    expect(toggle().getAttribute('aria-label')).toBe('Collapse all');
  });

  it('ignores plain arrows', () => {
    key('ArrowLeft', false);
    expect(TestBed.inject(DiffCollapse).in(null).isCollapsed(file('a.rs', 3))).toBe(false);
  });

  it('puts the stats chip and the three toggles in a row above the files, not in the title', () => {
    const host = fixture.nativeElement as HTMLElement;
    const title = host.querySelector('.title')!;
    expect(
      title.querySelector('app-collapse-all-toggle, app-wrap-toggle, app-diff-view-toggle'),
    ).toBeNull();
    const row = host.querySelector('.files-bar')!;
    expect(row).not.toBeNull();
    expect(row.compareDocumentPosition(host.querySelector('.meta')!)).toBe(
      Node.DOCUMENT_POSITION_PRECEDING,
    );
    expect(row.compareDocumentPosition(host.querySelector('app-file-diff')!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const chip = row.querySelector('app-stats-chip')!;
    expect(chip.querySelector('.files-n')!.textContent!.trim()).toBe('2');
    expect(chip.querySelector('.add')!.textContent).toBe('+903');
    expect(chip.querySelector('.del')!.textContent).toBe('−0');
    const tools = row.querySelector('.tools')!;
    expect([...tools.children].map((el) => el.tagName.toLowerCase())).toEqual([
      'app-collapse-all-toggle',
      'app-wrap-toggle',
      'app-diff-view-toggle',
    ]);
  });

  it('toggles every file from the files bar button', () => {
    toggle().click();
    fixture.detectChanges();
    expect(TestBed.inject(DiffCollapse).in(null).isCollapsed(file('a.rs', 3))).toBe(true);
    expect(toggle().getAttribute('aria-label')).toBe('Expand all');
  });
});

describe('commit details right-click', () => {
  const file: FileDiff = {
    status: 'M',
    path: 'a.rs',
    oldPath: null,
    added: 1,
    removed: 0,
    binary: null,
    hunks: [],
  };
  let fixture: ComponentFixture<CommitDetailsPane>;
  let menus: string[];

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideMockCommands(new MockCommands()) });
    fixture = TestBed.createComponent(CommitDetailsPane);
    fixture.componentRef.setInput('details', {
      ...COMMIT,
      sha: 'abc1234',
      refs: [{ kind: 'local', name: 'main', head: true }],
      files: [file],
    });
    menus = [];
    fixture.componentInstance.commitMenu.subscribe(() => menus.push('commit'));
    fixture.componentInstance.refMenu.subscribe(() => menus.push('ref'));
    fixture.componentInstance.fileMenu.subscribe(() => menus.push('file'));
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => document.getSelection()?.removeAllRanges());

  /** Right-clicks the first match of `selector`; true when the native menu would show. */
  function rightClick(selector: string): boolean {
    const target = (fixture.nativeElement as HTMLElement).querySelector(selector)!;
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    target.dispatchEvent(event);
    return !event.defaultPrevented;
  }

  it('opens the commit menu from the author, the SHA and the rest of the body', () => {
    expect(rightClick('.meta dd')).toBe(false);
    expect(rightClick('.sha')).toBe(false);
    expect(rightClick('.files')).toBe(false);
    expect(rightClick('.actions')).toBe(false);
    expect(menus).toEqual(['commit', 'commit', 'commit', 'commit']);
  });

  it('keeps the ref chip and file menus their own', () => {
    expect(rightClick('[data-ui~="ref-chip"]')).toBe(false);
    expect(rightClick('app-file-diff [data-ui~="file-header"], app-file-diff header')).toBe(false);
    expect(menus).toEqual(['ref', 'file']);
  });

  it('leaves selected text to the native edit menu', () => {
    const sha = (fixture.nativeElement as HTMLElement).querySelector('.sha')!;
    const range = document.createRange();
    range.selectNodeContents(sha);
    document.getSelection()!.addRange(range);

    expect(rightClick('.sha')).toBe(true);
    expect(menus).toEqual([]);
  });

  it('leaves selected text in a file header to the native edit menu', () => {
    const path = (fixture.nativeElement as HTMLElement).querySelector(
      'app-file-diff header .path',
    )!;
    const range = document.createRange();
    range.selectNodeContents(path);
    document.getSelection()!.addRange(range);

    expect(rightClick('app-file-diff header .path')).toBe(true);
    expect(menus).toEqual([]);
  });
});
