import { Component, computed, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { LayoutStore } from '../layout-store';
import { Tooltip } from '../tooltip/tooltip';

/**
 * The Diff view toggle (spec §15) in the "Changes" and commit details
 * headers: icon only, showing the current view; the tooltip names the action.
 * Both buttons drive the one saved choice.
 */
@Component({
  selector: 'app-diff-view-toggle',
  imports: [Icon, Tooltip],
  template: `
    <button
      type="button"
      [attr.aria-label]="tip()"
      [appTooltip]="tip()"
      (click)="layout.toggleDiffView()"
    >
      <app-icon [name]="split() ? 'diff-split' : 'diff-unified'" />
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
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    button:hover {
      color: var(--accent);
    }
  `,
})
export class DiffViewToggle {
  protected readonly layout = inject(LayoutStore);
  protected readonly split = computed(() => this.layout.layout().diffView === 'split');
  protected readonly tip = computed(() => (this.split() ? 'Show unified' : 'Show side by side'));
}
