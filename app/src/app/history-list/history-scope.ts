import { Component, computed, input, output } from '@angular/core';

import { Icon } from '../icon/icon';
import { Tooltip } from '../tooltip/tooltip';

/**
 * The bar at the top of the history list (spec §14). With the graph on it
 * holds one icon-only button: "Expand all merges" while any loaded merge is
 * collapsed, "Collapse all merges" once every one is expanded. Merges loaded
 * later start collapsed; nothing is saved.
 */
@Component({
  selector: 'app-history-scope',
  imports: [Icon, Tooltip],
  host: { class: 'scope', 'data-ui': 'history-scope' },
  template: `
    @if (graph()) {
      <button
        type="button"
        class="merges"
        [attr.aria-label]="tip()"
        [appTooltip]="tip()"
        (click)="toggleAllMerges.emit()"
      >
        <app-icon [name]="allMergesExpanded() ? 'fold-vertical' : 'unfold-vertical'" />
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      min-height: 22px;
      padding: 4px 8px 4px 12px;
      border-bottom: 1px solid var(--line);
      font-size: 12px;
      color: var(--muted);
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
export class HistoryScopeView {
  /** The graph is on: merges collapse, so the button shows. */
  readonly graph = input(false);
  readonly allMergesExpanded = input(false);
  readonly toggleAllMerges = output<void>();
  protected readonly tip = computed(() =>
    this.allMergesExpanded() ? 'Collapse all merges' : 'Expand all merges',
  );
}
