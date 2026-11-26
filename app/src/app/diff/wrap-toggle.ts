import { Component, computed, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { LayoutStore } from '../layout-store';
import { Tooltip } from '../tooltip/tooltip';

/**
 * The line wrap toggle (spec §15), next to the Diff view toggle: icon only,
 * pressed while long lines wrap. One saved choice for every diff.
 */
@Component({
  selector: 'app-wrap-toggle',
  imports: [Icon, Tooltip],
  template: `
    <button
      type="button"
      [class.on]="wrap()"
      [attr.aria-pressed]="wrap()"
      [attr.aria-label]="tip()"
      [appTooltip]="tip()"
      (click)="layout.toggleWrapLines()"
    >
      <app-icon name="text-wrap" />
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    button {
      display: inline-flex;
      padding: 2px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    button:hover {
      color: var(--accent);
    }
    button.on {
      background: var(--accent-soft);
      color: var(--accent);
    }
  `,
})
export class WrapToggle {
  protected readonly layout = inject(LayoutStore);
  protected readonly wrap = computed(() => this.layout.layout().wrapLines);
  protected readonly tip = computed(() =>
    this.wrap() ? "Don't wrap long lines" : 'Wrap long lines',
  );
}
