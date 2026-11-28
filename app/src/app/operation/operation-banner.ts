import { Component, computed, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { OperationStore } from './operation-store';
import { bannerStatus, conflictStatus, continueLabel } from './operation-text';
import { Tooltip } from '../tooltip/tooltip';

/** The operation banner, above the other banners (spec §24.2). */
@Component({
  selector: 'app-operation-banner',
  imports: [Icon, Tooltip],
  host: { '(document:keydown.escape)': 'store.disarm()' },
  template: `
    @if (store.operation(); as op) {
      <section class="banner" data-ui="operation-banner" aria-label="Operation in progress">
        <app-icon [name]="op.kind === 'rebase' ? 'git-pull-request-arrow' : 'git-merge'" />
        <span class="status" role="status">
          @for (segment of status(); track $index) {
            @if (segment.code) {
              <code>{{ segment.text }}</code>
            } @else {
              {{ segment.text }}
            }
          }
          <span class="conflicts" [class.ready]="conflicts().resolved">{{ conflicts().text }}</span>
        </span>
        @if (op.canSkip) {
          <button
            type="button"
            [class.armed]="store.armed() === 'skip'"
            [disabled]="store.stepReason() !== null"
            [appTooltip]="store.stepReason() ?? 'Skip commit'"
            (click)="store.request('skip')"
          >
            {{ store.armed() === 'skip' ? 'Click again to skip' : 'Skip' }}
          </button>
        }
        <button
          type="button"
          [class.armed]="store.armed() === 'abort'"
          [disabled]="store.stepReason() !== null"
          [appTooltip]="store.stepReason() ?? 'Abort operation'"
          (click)="store.request('abort')"
        >
          {{ store.armed() === 'abort' ? 'Click again to abort' : 'Abort' }}
        </button>
        <button
          class="primary"
          type="button"
          [class.ready]="store.continueReason() === null"
          [disabled]="store.continueReason() !== null"
          [appTooltip]="store.continueReason() ?? continueLabel(op.kind)"
          (click)="store.request('continue')"
        >
          {{ continueLabel(op.kind) }}
        </button>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .banner {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 8px 5px;
      padding: 8px 12px;
      border-radius: 9px;
      background: var(--warn-soft);
      color: var(--warn);
    }
    .status {
      flex: 1;
      min-width: 0;
    }
    code {
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--panel);
    }
    .conflicts {
      margin-left: 6px;
      white-space: nowrap;
    }
    .conflicts.ready {
      color: var(--add-text);
    }
    button {
      flex: none;
      padding: 4px 12px;
      border: 1px solid var(--warn);
      background: transparent;
      cursor: pointer;
    }
    button.primary.ready {
      background: var(--warn);
      color: var(--bg);
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    button.armed {
      background: var(--del-text);
      color: #fff;
      border-color: var(--del-text);
    }
  `,
})
export class OperationBanner {
  protected readonly store = inject(OperationStore);
  protected readonly continueLabel = continueLabel;
  protected readonly status = computed(() => {
    const op = this.store.operation();
    return op ? bannerStatus(op) : [];
  });
  protected readonly conflicts = computed(() => conflictStatus(this.store.conflicted()));
}
