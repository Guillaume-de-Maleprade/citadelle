import { Component, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { BranchSwitcherStore } from '../switchers/branch-switcher-store';

/** The gold vertical branch label during an operation (spec §24.2). */
@Component({
  selector: 'app-operation-rail',
  imports: [Icon],
  template: `
    <button
      type="button"
      [title]="branches.lockReason() ?? 'Switch branch'"
      aria-label="Open branch list"
      (click)="branches.show()"
    >
      <app-icon [name]="branches.operation()?.kind === 'rebase' ? 'rebase' : 'merge'" />
      <span>
        @for (segment of branches.operationLabel(); track $index) {
          @if (segment.code) {
            <code>{{ segment.text }}</code>
          } @else {
            {{ segment.text }}
          }
        }
      </span>
    </button>
  `,
  styles: `
    :host {
      flex: none;
      display: block;
      width: 36px;
      border-radius: 9px;
      background: var(--warn-soft);
    }
    button {
      display: flex;
      align-items: center;
      gap: 8px;
      writing-mode: vertical-rl;
      width: 36px;
      padding: 8px 4px;
      background: transparent;
      color: var(--warn);
      border: 0;
      cursor: pointer;
    }
  `,
})
export class OperationRail {
  protected readonly branches = inject(BranchSwitcherStore);
}
