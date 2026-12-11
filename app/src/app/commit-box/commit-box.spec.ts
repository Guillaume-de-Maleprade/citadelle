import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';
import { ContextMenuView } from '../menus/context-menu';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { CommitBox } from './commit-box';
import { CommitBoxStore } from './commit-box-store';

const ROOT = 'C:/code/app';

/** Every measured element is this wide: jsdom lays nothing out. */
const WIDTH = 100;
/** The space between the row's buttons; `.box-actions` uses the same `gap`. */
const GAP = 4;
/** A running action's button once its Cancel is armed. */
const ARMED_WIDTH = 160;

describe('commit box', () => {
  let mock: MockCommands;
  let fixture: ComponentFixture<CommitBox>;
  /** The ⋯ menu renders in the app's one context menu. */
  let menu: ComponentFixture<ContextMenuView>;
  /** The width the commit box actions get; jsdom reports 0 otherwise. */
  let rowWidth = 0;

  async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      menu.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  async function start(): Promise<void> {
    const repos = TestBed.inject(RepoStore);
    await repos.start();
    await repos.openPath(ROOT);
    await TestBed.inject(CommitBoxStore).refreshActions();
    fixture = TestBed.createComponent(CommitBox);
    menu = TestBed.createComponent(ContextMenuView);
    document.body.append(fixture.nativeElement, menu.nativeElement);
    await settle();
  }

  const field = () => document.querySelector<HTMLTextAreaElement>('textarea')!;
  const buttons = () => [...document.querySelectorAll<HTMLElement>('.bar [data-ui~="action"]')];
  const label = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function type(text: string): Promise<void> {
    field().value = text;
    field().dispatchEvent(new Event('input'));
    await settle();
  }

  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  beforeEach(() => {
    rowWidth = 3 * WIDTH + 2 * GAP;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      // "Click again to stop" is wider than the spinner.
      return new DOMRect(0, 0, this.classList.contains('armed') ? ARMED_WIDTH : WIDTH, 20);
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('box-actions') ? rowWidth : 0;
    });
    mock = new MockCommands();
    mock.repos.set(ROOT, { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` });
    mock.pickedFolder = ROOT;
    mock.counts = { unstaged: 0, staged: 1 };
    mock.commitBox = [
      placedAction({ id: 'draft', label: 'Draft', places: ['commit-box'] }),
      placedAction({ id: 'lint', label: 'Lint', places: ['commit-box'] }),
      placedAction({ id: 'sign', label: 'Sign', places: ['commit-box'], greyed: 'No key' }),
    ];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
  });

  afterEach(() => {
    fixture.destroy();
    menu.destroy();
    fixture.nativeElement.remove();
    menu.nativeElement.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('is one field line over one button row while empty', async () => {
    await start();

    expect(field().rows).toBe(1);
    expect(buttons().map(label)).toEqual(['Draft', 'Lint', 'Sign']);
    expect(document.querySelector('[data-ui~="commit-more"]')).toBeNull();
    expect(label(document.querySelector('[data-ui~="commit-button"]')!)).toBe('Commit');
  });

  it('grows one line per line of text, up to 8 lines, then scrolls', async () => {
    await start();

    await type('subject\n\nbody');
    expect(field().rows).toBe(3);

    await type(Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n'));
    expect(field().rows).toBe(8);
  });

  it("moves the actions that don't fit into the ⋯ menu, from the right end, and keeps Commit's label", async () => {
    // Room for one action and ⋯ (100 + 4 + 100), not for two.
    rowWidth = 2 * WIDTH + GAP + 10;
    await start();

    expect(buttons().map(label)).toEqual(['Draft']);
    expect(label(document.querySelector('[data-ui~="commit-button"]')!)).toBe('Commit');
    document.querySelector<HTMLElement>('[data-ui~="commit-more"]')!.click();
    await settle();

    const items = [
      ...document.querySelectorAll<HTMLElement>('[data-ui~="context-menu"] [data-ui~="action"]'),
    ];
    expect(items.map(label)).toEqual(['Lint', 'Sign']);
    expect(items.filter((item) => item.hasAttribute('data-ui-greyed')).map(label)).toEqual([
      'Sign',
    ]);
    items[0].click();
    await settle();

    expect(mock.started).toEqual([expect.objectContaining({ id: 'lint', place: 'commit-box' })]);
  });

  /** Starts a run of `id` in the shown repo, as the run store does. */
  function running(id: string): void {
    TestBed.inject(RunStore).running.set(
      new Map([[ROOT, { runId: 1, actionId: id, label: id, startedAt: 0 }]]),
    );
  }

  it('keeps a running action in the row, never in the ⋯ menu', async () => {
    // Room for one action and ⋯, not for two.
    rowWidth = 2 * WIDTH + GAP + 10;
    await start();
    running('lint');
    await settle();

    expect(buttons().map(label)).toEqual(['Cancel Lint']);
    expect(buttons()[0].hasAttribute('data-ui-running')).toBe(true);
    document.querySelector<HTMLElement>('[data-ui~="commit-more"]')!.click();
    await settle();
    const items = [
      ...document.querySelectorAll<HTMLElement>('[data-ui~="context-menu"] [data-ui~="action"]'),
    ];
    expect(items.map(label)).toEqual(['Draft', 'Sign']);
  });

  it('fits the row again when the running button changes width', async () => {
    await start();
    running('sign');
    await settle();
    expect(buttons().map(label)).toEqual(['Draft', 'Lint', 'Cancel Sign']);

    // The first click arms Cancel: "Click again to stop" stays reachable.
    buttons()[2].click();
    await settle();

    expect(buttons().map(label)).toEqual(['Click again to stop']);
    expect(document.querySelector('[data-ui~="commit-more"]')).not.toBeNull();
  });
});
