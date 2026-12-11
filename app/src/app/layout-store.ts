import { Service, inject, signal } from '@angular/core';

import { Commands, DiffView, Layout } from './commands/commands';

/** A divider never leaves a pane smaller than this share of its container. */
const MIN_SHARE = 0.15;

const DEFAULT_LAYOUT: Layout = {
  dividers: {},
  diffView: 'split',
  wrapLines: false,
};

/**
 * Dividers that no longer exist. App state from an older build can still hold
 * their share: it loads, and the next save drops it.
 */
const RETIRED_DIVIDERS = ['commit-box'];

/** Keeps a divider share inside the container, leaving room on both sides. */
export function clampShare(share: number): number {
  return Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share));
}

/** `layout` without the shares of retired dividers. */
function withoutRetired(layout: Layout): Layout {
  const dividers = Object.fromEntries(
    Object.entries(layout.dividers).filter(([name]) => !RETIRED_DIVIDERS.includes(name)),
  );
  return { ...layout, dividers };
}

/**
 * The window layout (spec §12): divider positions, the Diff view and line
 * wrap, read from app state at launch and saved back on every change. Shared by
 * all repos.
 */
@Service()
export class LayoutStore {
  private readonly commands = inject(Commands);

  readonly layout = signal<Layout>(DEFAULT_LAYOUT);

  /** Restores the saved layout; a failed read keeps the default. */
  async start(): Promise<void> {
    // The other window's saves (the Diff view in Settings) apply here at once.
    await this.commands.onLayoutChanged((layout) => this.layout.set(withoutRetired(layout)));
    try {
      this.layout.set(withoutRetired(await this.commands.loadLayout()));
    } catch {
      // App state is a convenience: the default layout still works.
    }
  }

  /** A divider's share, or `fallback` when it was never moved. */
  share(name: string, fallback: number): number {
    return this.layout().dividers[name] ?? fallback;
  }

  /** While dragging: moves a divider without saving. */
  previewShare(name: string, share: number): void {
    this.layout.update((layout) => ({
      ...layout,
      dividers: { ...layout.dividers, [name]: clampShare(share) },
    }));
  }

  /** End of a drag: moves a divider and saves. */
  setShare(name: string, share: number): void {
    this.update({ dividers: { ...this.layout().dividers, [name]: clampShare(share) } });
  }

  /** Double-click: back to the default position. */
  resetShare(name: string): void {
    const { [name]: _, ...dividers } = this.layout().dividers;
    this.update({ dividers });
  }

  /** The Diffs section in Settings (spec §27): unified or split. */
  setDiffView(diffView: DiffView): void {
    if (this.layout().diffView !== diffView) this.update({ diffView });
  }

  /** Unified or split, for every diff (spec §15). */
  toggleDiffView(): void {
    this.setDiffView(this.layout().diffView === 'split' ? 'unified' : 'split');
  }

  /** Long lines wrap, or scroll sideways (spec §15). */
  toggleWrapLines(): void {
    this.update({ wrapLines: !this.layout().wrapLines });
  }

  private update(change: Partial<Layout>): void {
    this.layout.update((layout) => ({ ...layout, ...change }));
    this.commands.saveLayout(this.layout()).catch(() => {
      // Not saved: the layout still applies for this session.
    });
  }
}
