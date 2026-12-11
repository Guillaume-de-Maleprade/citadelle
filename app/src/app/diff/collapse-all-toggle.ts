import { Component, computed, inject, input } from '@angular/core';

import { Icon } from '../icon/icon';
import { Tooltip } from '../tooltip/tooltip';
import { CollapsibleFile, DiffCollapse } from './collapse';

/**
 * The collapse all toggle (spec §15) next to the line wrap and Diff view
 * toggles: icon only, "Collapse all" while any listed file is expanded,
 * "Expand all" once every one is collapsed. One-shot: a press sets each
 * listed file's choice; files listed later follow the default.
 */
@Component({
  selector: 'app-collapse-all-toggle',
  imports: [Icon, Tooltip],
  template: `
    <button
      type="button"
      [disabled]="!hasDiffs()"
      [attr.aria-label]="tip()"
      [appTooltip]="tip()"
      (click)="collapse.in(null).toggleAll(files())"
    >
      <app-icon [name]="allCollapsed() ? 'chevrons-up-down' : 'chevrons-down-up'" />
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
    button:hover:not(:disabled) {
      color: var(--accent);
    }
    button:disabled {
      opacity: 0.4;
      cursor: default;
    }
  `,
})
export class CollapseAllToggle {
  /** Every file the pane lists. */
  readonly files = input.required<readonly CollapsibleFile[]>();
  protected readonly collapse = inject(DiffCollapse);
  /** Binary files have no diff to collapse: with only those, nothing to do. */
  protected readonly hasDiffs = computed(() => this.files().some((file) => !file.binary));
  protected readonly allCollapsed = computed(() =>
    this.collapse.in(null).allCollapsed(this.files()),
  );
  protected readonly tip = computed(() => (this.allCollapsed() ? 'Expand all' : 'Collapse all'));
}
