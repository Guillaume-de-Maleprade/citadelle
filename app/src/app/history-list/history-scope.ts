import { Component, computed, input, output } from '@angular/core';

import { HistoryScope } from '../commands/commands';
import { Icon } from '../icon/icon';
import { Tooltip } from '../tooltip/tooltip';

/**
 * The top of the history list (spec §14): HEAD, or the "Viewing" chip with
 * its ✕, and the All branches eye toggle, kept per repo (#135).
 */
@Component({
  selector: 'app-history-scope',
  imports: [Icon, Tooltip],
  host: { class: 'scope', 'data-ui': 'history-scope' },
  template: `
    @switch (scope().kind) {
      @case ('head') {
        <span class="head-scope">HEAD</span>
      }
      @default {
        <span class="viewing">
          {{ viewingLabel() }}
          @if (viewedBranch(); as branch) {
            <code>{{ branch }}</code>
          }
          <button type="button" aria-label="Return to HEAD history" (click)="leave.emit()">
            ×
          </button>
        </span>
      }
    }
    <button
      type="button"
      class="all"
      aria-label="All branches"
      [attr.aria-pressed]="scope().kind === 'all'"
      [appTooltip]="scope().kind === 'all' ? 'Show HEAD only' : 'Show all branches'"
      (click)="allBranches.emit(scope().kind !== 'all')"
    >
      <app-icon [name]="scope().kind === 'all' ? 'eye' : 'eye-off'" />
    </button>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 8px 4px 12px;
      border-bottom: 1px solid var(--line);
      font-size: 12px;
      color: var(--muted);
    }
    .viewing {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 0 4px 0 8px;
      border-radius: var(--radius);
      color: var(--accent);
      background: var(--accent-soft);
    }
    .viewing button {
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }
    .all {
      display: grid;
      place-items: center;
      width: 22px;
      height: 22px;
      margin-left: auto;
      padding: 0;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .all:hover {
      background: var(--panel2);
    }
    .all[aria-pressed='true'] {
      color: var(--accent);
    }
    .all app-icon {
      width: 14px;
      height: 14px;
    }
  `,
})
export class HistoryScopeView {
  readonly scope = input.required<HistoryScope>();
  /** The chip's ✕. */
  readonly leave = output<void>();
  /** The eye toggle: show all branches, or HEAD only. */
  readonly allBranches = output<boolean>();

  protected readonly viewingLabel = computed(() =>
    this.scope().kind === 'all' ? 'Viewing all branches' : 'Viewing',
  );
  protected readonly viewedBranch = computed(() => {
    const scope = this.scope();
    return scope.kind === 'branch' ? scope.name.replace(/^refs\/(heads|remotes)\//, '') : null;
  });
}
