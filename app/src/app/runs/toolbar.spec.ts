import { ComponentFixture, TestBed } from '@angular/core/testing';

import { App } from '../app';
import { MockCommands, placedAction, provideMockCommands } from '../commands/mock-commands';

const ROOT = 'C:/code/app';

/** Every measured element is this wide: jsdom lays nothing out. */
const WIDTH = 100;

describe('toolbar row', () => {
  let mock: MockCommands;
  let fixture: ComponentFixture<App>;
  /** The width the toolbar's actions get; jsdom reports 0 otherwise. */
  let rowWidth = 0;

  async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  async function start(): Promise<void> {
    fixture = TestBed.createComponent(App);
    document.body.append(fixture.nativeElement);
    await settle();
  }

  const toolbar = () => document.querySelector<HTMLElement>('[data-ui~="toolbar"]');
  const buttons = () => [...document.querySelectorAll<HTMLElement>('[data-ui~="action"]')];
  const label = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  beforeEach(() => {
    rowWidth = 0;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, WIDTH, 28),
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('actions') ? rowWidth : 0;
    });
    mock = new MockCommands();
    mock.repos.set(ROOT, { root: ROOT, gitDir: `${ROOT}/.git`, commonDir: `${ROOT}/.git` });
    mock.placed.toolbar = [
      placedAction({ id: 'fetch', label: 'Fetch' }),
      placedAction({ id: 'push', label: 'Push', greyed: 'Nothing to push' }),
      placedAction({ id: 'pull', label: 'Pull' }),
    ];
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
  });

  afterEach(() => {
    fixture.destroy();
    fixture.nativeElement.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('is absent with no repo open', async () => {
    await start();

    expect(document.querySelector('[data-ui~="title-bar"]')).not.toBeNull();
    expect(toolbar()).toBeNull();
  });

  it('sits under the tab row with the actions in place order when they fit', async () => {
    mock.launch = ROOT;
    rowWidth = 3 * WIDTH + 2 * 4;
    await start();

    const title = document.querySelector('[data-ui~="title-bar"]')!;
    expect(title.nextElementSibling?.matches('[data-ui~="tab-row"]')).toBe(true);
    expect(title.nextElementSibling?.nextElementSibling).toBe(toolbar());
    expect(title.querySelector('[data-ui~="action"]')).toBeNull();
    expect(buttons().map(label)).toEqual(['Fetch', 'Push', 'Pull']);
    expect(document.querySelector('[data-ui~="toolbar-more"]')).toBeNull();
  });

  it("moves the actions that don't fit into the ⋯ menu, where they run as from their button", async () => {
    mock.launch = ROOT;
    // Room for one action and ⋯ (100 + 4 + 100), not for two.
    rowWidth = 2 * WIDTH + 4 + 10;
    await start();
    window.dispatchEvent(new Event('resize'));
    await settle();

    expect(buttons().map(label)).toEqual(['Fetch']);
    const more = document.querySelector<HTMLElement>('[data-ui~="toolbar-more"]')!;
    more.click();
    await settle();

    const items = [
      ...document.querySelectorAll<HTMLElement>('[data-ui~="context-menu"] [data-ui~="action"]'),
    ];
    expect(items.map(label)).toEqual(['Push', 'Pull']);
    expect(items.filter((item) => item.hasAttribute('data-ui-greyed')).map(label)).toEqual([
      'Push',
    ]);
    items[1].click();
    await settle();

    expect(mock.started).toEqual([
      expect.objectContaining({ id: 'pull', place: 'toolbar', selection: expect.anything() }),
    ]);
    expect(document.querySelector('[data-ui~="context-menu"]')).toBeNull();
  });
});
