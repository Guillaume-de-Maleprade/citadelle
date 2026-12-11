import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from './commands/mock-commands';
import { LayoutStore, clampShare } from './layout-store';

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
    };

    await store.start();

    expect(store.share('history', 0.42)).toBe(0.3);
    expect(store.share('zones', 0.5)).toBe(0.5);
    expect(store.layout().diffView).toBe('unified');
  });

  it('takes the layout the other window saved, without saving it again', async () => {
    await store.start();
    mock.calls.length = 0;

    mock.emitLayout({ dividers: {}, diffView: 'unified', wrapLines: false });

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

  it('loads a layout that still has the retired commit box share, and drops it on the next save', async () => {
    mock.layout = {
      dividers: { 'commit-box': 0.6, zones: 0.4 },
      diffView: 'split',
      wrapLines: false,
    };

    await store.start();
    store.toggleWrapLines();

    expect(store.share('zones', 0.5)).toBe(0.4);
    expect(mock.layout.dividers).toEqual({ zones: 0.4 });
  });

  it('keeps long lines unwrapped until told otherwise, and saves the toggle', () => {
    expect(store.layout().wrapLines).toBe(false);

    store.toggleWrapLines();

    expect(mock.layout.wrapLines).toBe(true);
    expect(mock.calls).toEqual(['saveLayout']);
  });
});
