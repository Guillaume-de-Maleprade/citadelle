import { Component, ElementRef, inject, input, output } from '@angular/core';

/**
 * A divider between two panes (spec §12): drag to resize, double-click to
 * reset. It reports the share of its parent before the pointer (0 to 1):
 * `move` while dragging, `release` once at the end.
 */
@Component({
  selector: 'app-divider',
  host: {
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
      cursor: col-resize;
      touch-action: none;
      z-index: 1;
    }
    :host(.y) {
      width: auto;
      height: var(--gap);
      margin: calc(var(--gap) * -1) 0;
      cursor: row-resize;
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

  private share(event: PointerEvent): number {
    const box = this.host.nativeElement.parentElement!.getBoundingClientRect();
    return this.axis() === 'x'
      ? (event.clientX - box.left) / box.width
      : (event.clientY - box.top) / box.height;
  }
}
