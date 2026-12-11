import { Component } from '@angular/core';

/**
 * The bar at the top of the history list (spec §14). It holds no control
 * yet: the expand/collapse-all merges button comes with #265.
 */
@Component({
  selector: 'app-history-scope',
  host: { class: 'scope', 'data-ui': 'history-scope' },
  template: ``,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 22px;
      padding: 4px 8px 4px 12px;
      border-bottom: 1px solid var(--line);
      font-size: 12px;
      color: var(--muted);
    }
  `,
})
export class HistoryScopeView {}
