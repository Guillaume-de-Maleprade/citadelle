import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';
import { Icon } from '../icon/icon';
import { Tooltip } from '../tooltip/tooltip';
import { ActionsListStore } from './actions-list-store';

/** The actions list (§26): every action by layer; picking one opens the action editor (§33.1). */
@Component({
  selector: 'app-actions-list-dialog',
  imports: [Icon, Tooltip],
  template: `
    @if (store.hooks.dialog() === 'actions') {
      <dialog
        data-ui="actions-list"
        aria-label="Actions list"
        (cancel)="$event.preventDefault(); store.hooks.closeDialog()"
      >
        <header>
          <h2>Actions list</h2>
          <button
            type="button"
            class="close"
            aria-label="Close dialog"
            (click)="store.hooks.closeDialog()"
          >
            <app-icon name="x" />
          </button>
        </header>
        <div class="list-tools">
          <input
            class="filter"
            type="search"
            aria-label="Filter actions"
            placeholder="Filter by label or description…"
            [value]="store.query()"
            (input)="store.query.set($any($event.target).value)"
          />
          <button type="button" class="new-action" (click)="store.newAction()">
            <app-icon name="pencil" /> New action
          </button>
        </div>
        <nav class="actions-body" aria-label="Actions by layer">
          @for (group of store.groups(); track group.label) {
            <h3>{{ group.label }}</h3>
            @for (row of group.rows; track row.action.id) {
              <button
                type="button"
                class="action-row"
                [appTooltip]="'Edit ' + row.action.label"
                (click)="store.pick(row.action.id)"
              >
                <strong>{{ row.action.label }}</strong>
                @if (row.action.description) {
                  <span class="muted">{{ row.action.description }}</span>
                }
                <span class="marks">
                  @for (mark of row.marks; track mark) {
                    <span class="mark" [appTooltip]="mark">
                      @if (mark === row.action.shortcutWarning) {
                        <app-icon name="triangle-alert" />
                      }
                      {{ mark }}
                    </span>
                  }
                </span>
              </button>
            }
          } @empty {
            <p class="muted">No matching actions</p>
          }
        </nav>
        @for (error of store.config.errors(); track error.file) {
          <p class="error" role="alert">{{ error.message }}</p>
        }
      </dialog>
    }
  `,
  styleUrl: './actions-list-dialog.css',
})
export class ActionsListDialog {
  protected readonly store = inject(ActionsListStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    afterRenderEffect(() => {
      this.store.hooks.dialog();
      const dialog = this.host.querySelector<HTMLDialogElement>('dialog');
      if (dialog && !dialog.open) {
        dialog.showModal();
        dialog.querySelector<HTMLElement>('.filter')?.focus();
      }
    });
  }
}
