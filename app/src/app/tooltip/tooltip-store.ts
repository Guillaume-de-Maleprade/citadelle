import { Injectable, signal } from '@angular/core';

/** How long the pointer rests on an element before its tooltip shows. */
export const TOOLTIP_DELAY_MS = 450;

/** The tooltip showing: its lines and the element it describes. */
export interface ShownTooltip {
  lines: string[];
  anchor: HTMLElement;
}

/**
 * The window's one tooltip (spec §6.7): the `appTooltip` directive reports
 * hovers here and `app-tooltip` draws what shows.
 */
@Injectable({ providedIn: 'root' })
export class TooltipStore {
  readonly shown = signal<ShownTooltip | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: HTMLElement | null = null;

  /** The pointer rests on `anchor`: its `text` shows after a short delay. */
  hover(anchor: HTMLElement, text: string): void {
    this.cancel();
    if (!text) return;
    this.pending = anchor;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.shown.set({ lines: text.split('\n'), anchor });
    }, TOOLTIP_DELAY_MS);
  }

  /** The pointer left `anchor` (or clicked it): its tooltip goes. */
  leave(anchor: HTMLElement): void {
    if (this.pending === anchor) this.cancel();
    if (this.shown()?.anchor === anchor) this.shown.set(null);
  }

  /** Hides whatever shows, as a scroll or a key press does. */
  hide(): void {
    this.cancel();
    this.shown.set(null);
  }

  private cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
  }
}
