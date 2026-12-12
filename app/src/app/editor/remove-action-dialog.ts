import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { ActionEditorStore } from './action-editor-store';

/**
 * The Remove confirm (spec §33.4), shared by the action editor and the entry
 * menus: a removal has no undo in the window, so it asks in a modal. Cancel
 * takes focus, and Esc does the same.
 */
@Component({
  selector: 'app-remove-action-dialog',
  template: `
    @if (editor.removing(); as removing) {
      <div
        class="backdrop"
        (pointerdown)="
          $event.stopPropagation();
          $event.target === $event.currentTarget ? editor.cancelRemove() : undefined
        "
      >
        <section
          class="dialog"
          role="alertdialog"
          data-ui="remove-action-dialog"
          aria-modal="true"
          [attr.aria-label]="removing.title"
        >
          <h2>{{ removing.title }}</h2>
          @for (line of removing.lines; track line) {
            <p>{{ line }}</p>
          }
          <div class="buttons">
            <button type="button" class="secondary cancel" (click)="editor.cancelRemove()">
              Cancel
            </button>
            <button type="button" class="primary danger" (click)="editor.confirmRemove()">
              Remove
            </button>
          </div>
        </section>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 35;
      display: grid;
      place-items: center;
      background: var(--backdrop);
    }
    .dialog {
      width: min(440px, calc(100vw - 32px));
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 18px 20px;
      border-radius: var(--radius-lg);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    h2 {
      margin: 0;
      font-size: 15px;
      overflow-wrap: anywhere;
    }
    p {
      margin: 0;
    }
    .buttons {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 4px;
    }
    .buttons button {
      height: 30px;
      padding: 0 16px;
      border-radius: 6px;
      font: inherit;
      cursor: pointer;
    }
    .secondary {
      border: 1px solid var(--line);
      background: transparent;
      color: var(--text);
    }
    .primary.danger {
      border: 0;
      background: var(--del-word);
      color: #fff;
      font-weight: 600;
    }
  `,
})
export class RemoveActionDialog {
  protected readonly editor = inject(ActionEditorStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    let shown = false;
    afterRenderEffect(() => {
      const open = this.editor.removing() !== null;
      if (open && !shown) this.host.querySelector<HTMLElement>('.cancel')?.focus();
      shown = open;
    });
  }
}
