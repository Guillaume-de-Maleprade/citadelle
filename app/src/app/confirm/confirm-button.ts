import { Component, OnDestroy, input, output } from '@angular/core';

import { TwoClick } from './two-click';
import { Tooltip } from '../tooltip/tooltip';

/**
 * A danger button behind a two-click confirm (spec §16.4): the first click
 * turns it solid red and reads `armedLabel`; the second emits `confirmed`.
 */
@Component({
  selector: 'app-confirm-button',
  imports: [Tooltip],
  host: { '(document:keydown.escape)': 'confirm.disarm()' },
  template: `
    <button
      class="act"
      type="button"
      [class.armed]="confirm.armed()"
      [appTooltip]="confirm.armed() ? 'Click again to confirm' : label()"
      (click)="$event.stopPropagation(); click()"
      (pointerleave)="confirm.disarm()"
    >
      {{ confirm.armed() ? armedLabel() : label() }}
    </button>
  `,
  styles: `
    .act {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 8px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel);
      color: var(--text);
      font: 12px var(--font);
      cursor: pointer;
    }
    .act:hover {
      border-color: var(--del-text);
    }
    .act.armed {
      border-color: var(--del-text);
      background: var(--del-text);
      color: #fff;
    }
  `,
})
export class ConfirmButton implements OnDestroy {
  readonly label = input.required<string>();
  readonly armedLabel = input('Confirm discard');
  readonly confirmed = output<void>();

  protected readonly confirm = new TwoClick();

  protected click(): void {
    if (this.confirm.click()) this.confirmed.emit();
  }

  ngOnDestroy(): void {
    this.confirm.disarm();
  }
}
