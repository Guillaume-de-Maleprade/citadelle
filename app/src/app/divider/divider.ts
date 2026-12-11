import { Component, ElementRef, inject, input, output } from '@angular/core';

/**
 * A divider between two panes (spec §12): drag to resize, double-click to
 * reset. It reports the share of its parent the pane before it takes (0 to 1):
 * `move` while dragging, `release` once at the end.
 */
@Component({
  selector: 'app-divider',
  host: {
    'data-ui': 'divider',
    role: 'separator',
    '[attr.aria-orientation]': "axis() === 'x' ? 'vertical' : 'horizontal'",
    '[class.y]': "axis() === 'y'",
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'drag($event)',
    '(pointerup)': 'end($event)',
    '(dblclick)': 'reset.emit()',
  },
  template: '',
  styles: `
    :host {
      flex: none;
      /* It takes the place of the flex gap it sits in: with a negative
         margin of one gap each side, two panes stay one gap apart. */
      width: var(--gap);
      margin: 0 calc(var(--gap) * -1);
      position: relative;
      cursor: col-resize;
      touch-action: none;
      z-index: 1;
    }
    /* The gap is only 3px: a wider invisible strip keeps the divider easy to grab. */
    :host::before {
      content: '';
      position: absolute;
      inset: 0 -2px;
    }
    :host(.y) {
      width: auto;
      height: var(--gap);
      margin: calc(var(--gap) * -1) 0;
      cursor: row-resize;
    }
    :host(.y)::before {
      inset: -2px 0;
    }
    :host(:hover) {
      background: var(--accent-soft);
    }
  `,
})
export class Divider {
  /** `x`: panes side by side; `y`: stacked. */
  readonly axis = input<'x' | 'y'>('x');
  readonly move = output<number>();
  readonly release = output<number>();
  readonly reset = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private dragging = false;

  protected start(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.dragging = true;
    this.host.nativeElement.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  protected drag(event: PointerEvent): void {
    if (this.dragging) this.move.emit(this.share(event));
  }

  protected end(event: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.release.emit(this.share(event));
  }

  /**
   * The flex-basis share for the pane before the divider: a share of the
   * parent's content box, measured from where that pane starts (not from the
   * parent's edge: a pinned branch tree may come first), so the divider's
   * centre lands under the pointer.
   */
  private share(event: PointerEvent): number {
    const host = this.host.nativeElement;
    const parent = host.parentElement!;
    const pane = (host.previousElementSibling ?? parent).getBoundingClientRect();
    const own = host.getBoundingClientRect();
    const style = getComputedStyle(parent);
    const px = (value: string) => parseFloat(value) || 0;
    const box = parent.getBoundingClientRect();
    return this.axis() === 'x'
      ? (event.clientX - own.width / 2 - pane.left) /
          (box.width - px(style.paddingLeft) - px(style.paddingRight))
      : (event.clientY - own.height / 2 - pane.top) /
          (box.height - px(style.paddingTop) - px(style.paddingBottom));
  }
}
