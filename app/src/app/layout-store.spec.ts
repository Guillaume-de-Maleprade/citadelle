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
      zoneOrientation: 'stacked',
      diffView: 'unified',
      wrapLines: false,
    };

    await store.start();

    expect(store.share('history', 0.42)).toBe(0.3);
    expect(store.share('zones', 0.5)).toBe(0.5);
    expect(store.layout().zoneOrientation).toBe('stacked');
    expect(store.layout().diffView).toBe('unified');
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

  it('keeps long lines unwrapped until told otherwise, and saves the toggle', () => {
    expect(store.layout().wrapLines).toBe(false);

    store.toggleWrapLines();

    expect(mock.layout.wrapLines).toBe(true);
    expect(mock.calls).toEqual(['saveLayout']);
  });

  it('stacks the zones until told otherwise, and saves the toggle', () => {
    expect(store.layout().zoneOrientation).toBe('stacked');

    store.toggleZoneOrientation();

    expect(mock.layout.zoneOrientation).toBe('sideBySide');
    expect(mock.calls).toEqual(['saveLayout']);
  });
});
