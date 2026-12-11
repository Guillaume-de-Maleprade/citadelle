import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from './commands/mock-commands';
import { COMMIT_BOX_DIVIDER, LayoutStore, clampShare } from './layout-store';

describe('LayoutStore', () => {
  let mock: MockCommands;
  let store: LayoutStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(LayoutStore);
  });

  it('restores the saved layout at launch', async () => {
    mock.layout = {
      dividers: { history: 0.3 },
      diffView: 'unified',
      wrapLines: false,
      historyColumns: { graph: 90 },
    };

    await store.start();

    expect(store.share('history', 0.42)).toBe(0.3);
    expect(store.share('zones', 0.5)).toBe(0.5);
    expect(store.layout().diffView).toBe('unified');
    expect(store.layout().historyColumns).toEqual({ graph: 90 });
  });

  it('takes the layout the other window saved, without saving it again', async () => {
    await store.start();
    mock.calls.length = 0;

    mock.emitLayout({ dividers: {}, diffView: 'unified', wrapLines: false, historyColumns: {} });

    expect(store.layout().diffView).toBe('unified');
    expect(mock.calls).toEqual([]);
  });

  it('shows split diffs until told otherwise, and saves the toggle', () => {
    expect(store.layout().diffView).toBe('split');

    store.toggleDiffView();
    expect(mock.layout.diffView).toBe('unified');
    store.toggleDiffView();

    expect(mock.layout.diffView).toBe('split');
    expect(mock.calls).toEqual(['saveLayout', 'saveLayout']);
  });

  it('saves a moved divider, kept inside its container, and resets it', async () => {
    store.setShare('zones', 0.97);
    await Promise.resolve();

    expect(mock.layout.dividers).toEqual({ zones: 0.85 });
    store.resetShare('zones');
    expect(mock.layout.dividers).toEqual({});
    expect(clampShare(0.01)).toBe(0.15);
  });

  it('lets the commit box divider go all the way down: its pane keeps one line of message', () => {
    store.setShare(COMMIT_BOX_DIVIDER, 0.99);
    expect(store.share(COMMIT_BOX_DIVIDER, 0.78)).toBe(0.99);
    store.setShare(COMMIT_BOX_DIVIDER, 0.01);
    expect(store.share(COMMIT_BOX_DIVIDER, 0.78)).toBe(0.15);
  });

  it('resizes a history column while dragging, and saves it at the end', () => {
    store.previewColumn('author', 180.4);
    expect(store.layout().historyColumns).toEqual({ author: 180 });
    expect(mock.calls).toEqual([]);

    store.setColumn('author', 200);

    expect(mock.layout.historyColumns).toEqual({ author: 200 });
    expect(mock.calls).toEqual(['saveLayout']);
  });

  it('keeps long lines unwrapped until told otherwise, and saves the toggle', () => {
    expect(store.layout().wrapLines).toBe(false);

    store.toggleWrapLines();

    expect(mock.layout.wrapLines).toBe(true);
    expect(mock.calls).toEqual(['saveLayout']);
  });
});
