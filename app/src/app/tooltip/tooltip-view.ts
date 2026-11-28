import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  inject,
  signal,
} from '@angular/core';

import { placeBelow } from './place';
import { TooltipStore } from './tooltip-store';

/**
 * The window's one tooltip card (spec §6.7), placed under the hovered
 * element and kept inside the window. A `Runs: …` or `Shortcut: …` line
 * shows its muted caption above the value: the command as a wrapping
 * monospace block, the shortcut as a key (#137).
 */
@Component({
  selector: 'app-tooltip',
  host: {
    '(document:keydown)': 'store.hide()',
    '(window:blur)': 'store.hide()',
  },
  template: `
    @if (store.shown(); as shown) {
      <div
        class="tip"
        data-ui="tooltip"
        role="tooltip"
        [style.left.px]="at().x"
        [style.top.px]="at().y"
      >
        @for (line of shown.lines; track $index) {
          @if (line.startsWith('Runs: ')) {
            <div class="field">
              <span class="caption">Runs</span>
              <code>{{ line.slice(6) }}</code>
            </div>
          } @else if (line.startsWith('Shortcut: ')) {
            <div class="field">
              <span class="caption">Shortcut</span>
              <kbd>{{ line.slice(10) }}</kbd>
            </div>
          } @else {
            <div [class.first]="$first">{{ line }}</div>
          }
        }
      </div>
    }
  `,
  styles: `
    .tip {
      position: fixed;
      z-index: 40;
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-width: 420px;
      padding: 6px 10px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      box-shadow: var(--shadow);
      color: var(--text);
      font-size: 12px;
      line-height: 1.4;
      pointer-events: none;
      overflow-wrap: anywhere;
    }
    .first {
      font-weight: 600;
    }
    /* A caption above its value (#137). */
    .field {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
    }
    .caption {
      color: var(--muted);
    }
    code,
    kbd {
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--panel2);
      font: 11px var(--mono);
    }
    code {
      display: block;
      align-self: stretch;
      padding: 3px 6px;
      white-space: pre-wrap;
    }
  `,
})
export class TooltipView {
  protected readonly store = inject(TooltipStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly at = signal({ x: -9999, y: -9999 });

  constructor() {
    // Any scroll, in a pane or a dialog, moves the anchor away.
    const onScroll = () => this.store.hide();
    document.addEventListener('scroll', onScroll, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', onScroll, true));
    afterRenderEffect(() => {
      const shown = this.store.shown();
      const card = this.host.querySelector<HTMLElement>('.tip');
      if (!shown || !card) return;
      const next = placeBelow(
        shown.anchor.getBoundingClientRect(),
        { width: card.offsetWidth, height: card.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      const current = this.at();
      if (current.x !== next.x || current.y !== next.y) this.at.set(next);
    });
  }
}
