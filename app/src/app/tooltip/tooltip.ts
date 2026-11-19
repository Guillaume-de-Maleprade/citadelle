import { Directive, ElementRef, OnDestroy, inject, input } from '@angular/core';

import { TooltipStore } from './tooltip-store';

/**
 * Gives an element the window's styled tooltip in place of the native
 * `title`: `<button [appTooltip]="tip(action)">`. Lines split on `\n`.
 */
@Directive({
  selector: '[appTooltip]',
  host: {
    '[attr.aria-description]': 'appTooltip() || null',
    '(mouseenter)': 'store.hover(host, appTooltip())',
    '(mouseleave)': 'store.leave(host)',
    '(pointerdown)': 'store.leave(host)',
  },
})
export class Tooltip implements OnDestroy {
  readonly appTooltip = input<string>('');
  protected readonly store = inject(TooltipStore);
  protected readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  ngOnDestroy(): void {
    this.store.leave(this.host);
  }
}
