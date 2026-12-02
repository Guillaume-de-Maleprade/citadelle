import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { WorktreeStore } from './worktree-store';

/**
 * The worktree dialogs (#173): Create worktree (an existing or a new branch,
 * and a folder that follows the branch until typed in), and Remove anyway
 * when a worktree has changes. Esc or Cancel closes it.
 */
@Component({
  selector: 'app-worktree-dialog',
  template: `
    @if (store.dialog(); as dialog) {
      <div
        class="backdrop"
        (pointerdown)="$event.target === $event.currentTarget && store.cancel()"
        (keydown.escape)="store.cancel()"
      >
        @if (dialog.kind === 'create') {
          <form
            class="dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Create worktree"
            data-ui="worktree-dialog"
            (submit)="$event.preventDefault(); store.create()"
          >
            <h2>Create worktree</h2>
            <div class="choices" role="radiogroup" aria-label="Branch">
              <label class="choice">
                <input
                  type="radio"
                  name="worktree-branch"
                  [checked]="!dialog.create"
                  (change)="store.edit({ create: false, branch: dialog.branches[0] ?? '' })"
                />
                Existing branch
              </label>
              <label class="choice">
                <input
                  type="radio"
                  name="worktree-branch"
                  [checked]="dialog.create"
                  (change)="store.edit({ create: true, branch: '' })"
                />
                New branch
              </label>
            </div>
            <div class="field">
              @if (dialog.create) {
                <label class="title" for="worktree-new-branch"
                  >New branch, from the current commit</label
                >
                <input
                  id="worktree-new-branch"
                  class="text"
                  autocomplete="off"
                  spellcheck="false"
                  [value]="dialog.branch"
                  (input)="store.edit({ branch: $any($event.target).value })"
                />
              } @else {
                <label class="title" for="worktree-branch">Branch</label>
                <select
                  id="worktree-branch"
                  class="text"
                  [value]="dialog.branch"
                  (change)="store.edit({ branch: $any($event.target).value })"
                >
                  @for (branch of dialog.branches; track branch) {
                    <option [value]="branch" [selected]="branch === dialog.branch">
                      {{ branch }}
                    </option>
                  }
                </select>
              }
            </div>
            <div class="field">
              <label class="title" for="worktree-folder">Folder</label>
              <input
                id="worktree-folder"
                class="text"
                autocomplete="off"
                spellcheck="false"
                [value]="dialog.folder"
                (input)="store.edit({ folder: $any($event.target).value })"
              />
            </div>
            @if (store.createReason(dialog); as reason) {
              <span class="reason">{{ reason }}</span>
            }
            <div class="buttons">
              <button type="button" class="secondary" (click)="store.cancel()">Cancel</button>
              <button
                type="submit"
                class="primary"
                [disabled]="store.createReason(dialog) !== null"
              >
                Create
              </button>
            </div>
          </form>
        } @else {
          <form
            class="dialog"
            role="alertdialog"
            aria-modal="true"
            aria-label="Remove worktree"
            data-ui="worktree-dialog"
            (submit)="$event.preventDefault(); store.removeAnyway()"
          >
            <h2>Remove worktree</h2>
            <p class="message">
              <code>{{ dialog.path }}</code> has uncommitted changes or untracked files. Removing it
              deletes them.
            </p>
            <div class="buttons">
              <button type="button" class="secondary" (click)="store.cancel()">Cancel</button>
              <button type="submit" class="primary danger">Remove anyway</button>
            </div>
          </form>
        }
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 30;
      display: grid;
      place-items: center;
      background: var(--backdrop);
    }
    .dialog {
      width: min(520px, calc(100vw - 32px));
      max-height: calc(100vh - 64px);
      overflow: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 18px 20px;
      border-radius: var(--radius-lg);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    h2 {
      margin: 0;
      font-size: 15px;
    }
    .message {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .title {
      color: var(--muted);
      font-size: 12px;
    }
    .text {
      height: 30px;
      padding: 0 8px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel2);
      color: var(--text);
      font: 13px var(--mono);
    }
    .text:focus {
      outline: 2px solid var(--accent);
      outline-offset: -1px;
    }
    .choices {
      display: flex;
      gap: 16px;
    }
    .choice {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }
    .reason {
      color: var(--warn);
    }
    .buttons {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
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
    .primary {
      border: 0;
      background: var(--accent);
      color: #fff;
      font-weight: 600;
    }
    .primary.danger {
      background: var(--del-word);
    }
    .primary:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `,
})
export class WorktreeDialog {
  protected readonly store = inject(WorktreeStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // The first field, or the confirm button, takes focus when a dialog opens.
    let shown: string | null = null;
    afterRenderEffect(() => {
      const kind = this.store.dialog()?.kind ?? null;
      if (kind !== null && kind !== shown) {
        const first = kind === 'create' ? 'input[type="radio"]:checked' : 'button[type="submit"]';
        this.host.querySelector<HTMLElement>(first)?.focus();
      }
      shown = kind;
    });
  }
}
