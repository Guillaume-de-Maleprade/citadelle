import { Injector, afterNextRender, signal } from '@angular/core';

import { Tab } from './tab-row';
import { TabStore } from './tab-store';

/** What a drag moves: a tab, or a whole group by its chip. */
export interface Dragged {
  kind: 'tab' | 'group';
  id: number;
}

/** Where a dragged tab lands: an index of the row without it, and its group (see `moveTab`). */
interface Drop {
  index: number;
  into?: number | null;
}

/** A press turns into a drag past this many pixels. */
const DRAG_START_PX = 5;
/** How long the other tabs take to slide into their new places. */
const SLIDE_MS = 150;

/**
 * Chrome-style dragging in the tab row (`docs/spec/tabs.md`): the dragged
 * tab or group follows the pointer and the row reorders live under it, the
 * other tabs sliding aside to open the gap where it lands.
 *
 * Positions are read from layout (`offsetLeft`), which ignores the
 * transforms that slide and carry tabs, so the drop point stays steady
 * while they move. They are in the strip's content pixels: scrolled
 * content counts.
 */
export class TabDrag {
  readonly dragged = signal<Dragged | null>(null);
  private press: (Dragged & { x: number }) | null = null;
  /** Pointer offset into the dragged element when the drag started. */
  private grab = 0;
  /** The dragged element's left edge, as last drawn. */
  private left = 0;
  private swallow = false;

  constructor(
    private readonly tabs: TabStore,
    private readonly strip: () => HTMLElement | undefined,
    private readonly injector: Injector,
  ) {}

  is(kind: Dragged['kind'], id: number): boolean {
    const dragged = this.dragged();
    return dragged?.kind === kind && dragged.id === id;
  }

  /** A press on a tab or chip; it becomes a drag once the pointer moves far enough. */
  pressOn(event: PointerEvent, target: Dragged): void {
    if (event.button !== 0 || (event.target as Element).closest('.close')) return;
    this.press = { ...target, x: event.clientX };
  }

  move(event: PointerEvent): void {
    const press = this.press;
    const strip = this.strip();
    if (!press || !strip) return;
    if (this.dragged() === null) {
      if (Math.abs(event.clientX - press.x) < DRAG_START_PX) return;
      const element = this.element(strip, press);
      if (!element) return;
      this.grab = contentX(strip, press.x) - layoutLeft(element, strip);
      this.dragged.set({ kind: press.kind, id: press.id });
    }
    const element = this.element(strip, press);
    if (!element) return;
    this.left = clamp(
      contentX(strip, event.clientX) - this.grab,
      0,
      strip.scrollWidth - element.offsetWidth,
    );
    const before = this.tabs.row();
    const old = positions(strip);
    if (press.kind === 'tab') {
      const drop = this.tabDrop(strip, press.id, this.left + element.offsetWidth / 2);
      void this.tabs.move(press.id, drop.index, drop.into);
    } else {
      void this.tabs.moveGroup(press.id, this.groupDrop(strip, element, press.id));
    }
    if (this.tabs.row() === before) this.follow(strip);
    else
      afterNextRender(
        () => {
          this.slide(strip, old);
          this.follow(strip);
        },
        { injector: this.injector },
      );
  }

  /** The drop: the dragged element settles into its place. */
  end(): void {
    const dragged = this.dragged();
    const strip = this.strip();
    this.press = null;
    if (!dragged) return;
    this.dragged.set(null);
    this.swallow = true;
    setTimeout(() => (this.swallow = false));
    const element = strip && this.element(strip, dragged);
    if (!element) return;
    const offset = this.left - layoutLeft(element, strip);
    element.style.transform = '';
    settle(element, offset);
  }

  /** True for the click that ends a drag, which should do nothing. */
  swallowClick(): boolean {
    return this.swallow;
  }

  private element(strip: HTMLElement, dragged: Dragged): HTMLElement | null {
    const selector =
      dragged.kind === 'tab' ? `[data-tab="${dragged.id}"]` : `.group[data-span="${dragged.id}"]`;
    return strip.querySelector<HTMLElement>(selector);
  }

  /** Draws the dragged element at `left`, wherever the row put it. */
  private follow(strip: HTMLElement): void {
    const dragged = this.dragged();
    const element = dragged && this.element(strip, dragged);
    if (element)
      element.style.transform = `translateX(${this.left - layoutLeft(element, strip)}px)`;
  }

  /** Slides each moved tab, chip and group from where it was drawn (`old`) to its new place. */
  private slide(strip: HTMLElement, old: Map<string, Place>): void {
    const dragged = this.dragged();
    const skip = dragged && this.element(strip, dragged);
    const places = positions(strip, false);
    for (const [key, now] of places) {
      const before = old.get(key);
      if (!before || now.element === skip || (skip && skip.contains(now.element))) continue;
      let offset = before.left - now.left;
      // Inside the same group, it slides only by its move within the group, which slides itself.
      if (now.parent !== null && before.parent === now.parent) {
        const parentBefore = old.get(now.parent);
        const parentNow = places.get(now.parent);
        if (parentBefore && parentNow) offset -= parentBefore.left - parentNow.left;
      }
      if (Math.abs(offset) < 0.5) continue;
      for (const animation of now.element.getAnimations()) animation.cancel();
      settle(now.element, offset);
    }
  }

  /**
   * Where tab `id` lands with its middle at `x`: before the first tab or
   * chip whose middle is right of it. Just right of an open group's chip,
   * it joins that group at its start.
   */
  private tabDrop(strip: HTMLElement, id: number, x: number): Drop {
    const without = this.tabs.row().tabs.filter((tab) => tab.id !== id);
    const drop = this.tabDropAmong(strip, without, id, x);
    if (drop.into !== undefined) return drop;
    // Past the right end of the group it would sit after, it leaves that group.
    const left = without[drop.index - 1]?.group ?? null;
    const span = strip.querySelector<HTMLElement>(`.group[data-span="${left}"]`);
    return span && x > layoutLeft(span, strip) + span.offsetWidth ? { ...drop, into: null } : drop;
  }

  private tabDropAmong(strip: HTMLElement, without: readonly Tab[], id: number, x: number): Drop {
    const indexOf = (tabId: number) => without.findIndex((tab) => tab.id === tabId);
    let into: number | undefined;
    for (const element of strip.querySelectorAll<HTMLElement>('[data-tab], [data-group]')) {
      const middle = layoutLeft(element, strip) + element.offsetWidth / 2;
      const tabId = element.dataset['tab'];
      if (tabId !== undefined) {
        if (Number(tabId) === id) continue;
        if (x < middle) return { index: indexOf(Number(tabId)), into };
        into = undefined;
        continue;
      }
      const group = Number(element.dataset['group']);
      const first = without.findIndex((tab) => tab.group === group);
      if (first < 0) continue;
      if (x < middle) return { index: first };
      // Past a collapsed chip, the next tab or chip (or the end) lands it after the group.
      const collapsed = this.tabs.row().groups.find((g) => g.id === group)?.collapsed;
      into = collapsed ? undefined : group;
    }
    return { index: without.length };
  }

  /**
   * Where group `id` lands, as an index of the row without its tabs: it
   * passes a tab or group on its right once its right edge crosses that
   * one's middle, and one on its left once its left edge does.
   */
  private groupDrop(strip: HTMLElement, element: HTMLElement, id: number): number {
    const without = this.tabs.row().tabs.filter((tab) => tab.group !== id);
    const right = this.left + element.offsetWidth;
    let passedSelf = false;
    for (const piece of strip.children) {
      if (!(piece instanceof HTMLElement)) continue;
      if (piece === element) {
        passedSelf = true;
        continue;
      }
      const span = piece.dataset['span'];
      const first =
        span !== undefined
          ? without.findIndex((tab) => tab.group === Number(span))
          : without.findIndex((tab) => tab.id === Number(piece.dataset['tab']));
      if (first < 0) continue;
      const middle = layoutLeft(piece, strip) + piece.offsetWidth / 2;
      if (passedSelf ? right < middle : this.left < middle) return first;
    }
    return without.length;
  }
}

/** One tab, chip or group as drawn or laid out, and the group holding it. */
interface Place {
  element: HTMLElement;
  left: number;
  parent: string | null;
}

/** Every tab, chip and group, keyed; `drawn` reads where they show, else their layout. */
function positions(strip: HTMLElement, drawn = true): Map<string, Place> {
  const places = new Map<string, Place>();
  const origin = strip.getBoundingClientRect().left - strip.scrollLeft;
  for (const element of strip.querySelectorAll<HTMLElement>('[data-tab], .group[data-span]')) {
    const key =
      element.dataset['tab'] !== undefined
        ? `t${element.dataset['tab']}`
        : `g${element.dataset['span']}`;
    const holder = element.parentElement?.closest<HTMLElement>('.group[data-span]');
    places.set(key, {
      element,
      left: drawn ? element.getBoundingClientRect().left - origin : layoutLeft(element, strip),
      parent: holder ? `g${holder.dataset['span']}` : null,
    });
  }
  return places;
}

/** `element`'s left edge in the strip's content, ignoring transforms. */
function layoutLeft(element: HTMLElement, strip: HTMLElement): number {
  let left = 0;
  for (let at: Element | null = element; at && at !== strip; at = (at as HTMLElement).offsetParent)
    left += (at as HTMLElement).offsetLeft;
  return left;
}

function contentX(strip: HTMLElement, clientX: number): number {
  return clientX - strip.getBoundingClientRect().left + strip.scrollLeft;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)));
}

/** Slides `element` from `offset` pixels away back to its place. */
function settle(element: HTMLElement, offset: number): void {
  if (Math.abs(offset) < 0.5) return;
  element.animate([{ transform: `translateX(${offset}px)` }, { transform: 'none' }], {
    duration: SLIDE_MS,
    easing: 'ease-out',
  });
}
