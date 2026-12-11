import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { WorktreeStore } from './worktree-store';

/**
 * The worktree dialogs (#173): Create worktree (an existing branch from a
 * searchable picker (#182) or a new branch, and a folder that follows the
 * branch until typed in), and Remove anyway when a worktree has changes.
 * Esc or Cancel closes it.
 */
@Component({
  selector: 'app-worktree-dialog',
  imports: [Icon],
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
              <label class="choice" [class.greyed]="store.existingReason(dialog) !== null">
                <input
                  type="radio"
                  name="worktree-branch"
                  [checked]="!dialog.create"
                  [disabled]="store.existingReason(dialog) !== null"
                  (change)="store.edit({ create: false })"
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
            @if (store.existingReason(dialog); as reason) {
              <span class="note">{{ reason }}</span>
            }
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
                <input
                  id="worktree-branch"
                  class="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="worktree-branch-options"
                  placeholder="Filter branches"
                  autocomplete="off"
                  spellcheck="false"
                  [attr.aria-activedescendant]="dialog.active ? optionId(dialog.active) : null"
                  [value]="dialog.query"
                  (input)="store.filter($any($event.target).value)"
                  (keydown.arrowdown)="$event.preventDefault(); store.move(1)"
                  (keydown.arrowup)="$event.preventDefault(); store.move(-1)"
                  (keydown.enter)="store.enter() ? $event.preventDefault() : undefined"
                />
                <div class="list" id="worktree-branch-options" role="listbox" aria-label="Branches">
                  @for (group of store.pickerGroups(); track group.title) {
                    <div role="group" [attr.aria-label]="group.title">
                      <div class="group" aria-hidden="true">{{ group.title }}</div>
                      @for (option of group.options; track option.fullName) {
                        <div
                          class="row"
                          role="option"
                          [id]="optionId(option.fullName)"
                          [class.active]="option.fullName === dialog.active"
                          [class.picked]="option.fullName === dialog.picked"
                          [class.greyed]="option.worktree !== null"
                          [attr.aria-selected]="option.fullName === dialog.picked"
                          [attr.aria-disabled]="option.worktree !== null"
                          (pointerdown)="$event.preventDefault()"
                          (click)="store.pick(option)"
                        >
                          <span class="label">{{ option.name }}</span>
                          @if (option.fullName === dialog.picked) {
                            <app-icon class="check" name="check" />
                          }
                          @if (option.worktree; as folder) {
                            <span class="sub">in worktree {{ folder }}</span>
                          }
                        </div>
                      }
                    </div>
                  } @empty {
                    <div class="note">No matching branch</div>
                  }
                </div>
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
    .choice.greyed {
      opacity: 0.5;
      cursor: default;
    }
    .note {
      color: var(--muted);
    }
    .list {
      max-height: 232px;
      overflow-y: auto;
      padding: 2px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel2);
    }
    .group {
      padding: 4px 8px 2px;
      color: var(--muted);
      font-size: 11px;
      font-weight: 600;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 26px;
      padding: 0 8px;
      border-radius: var(--radius);
      cursor: pointer;
    }
    .row.active {
      background: var(--accent-soft);
    }
    .row.picked .label {
      color: var(--accent);
      font-weight: 600;
    }
    .row .check {
      color: var(--accent);
    }
    .row.greyed {
      opacity: 0.5;
      cursor: default;
    }
    .row .label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: 13px var(--mono);
    }
    .row .sub {
      color: var(--muted);
      font-size: 12px;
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

  /** The DOM id of a picker row, for `aria-activedescendant`. */
  protected optionId(fullName: string): string {
    return `worktree-option-${fullName.replace(/[^\w-]/g, '_')}`;
  }

  constructor() {
    // The branch field (the filter, or the new branch's name), or the
    // confirm button, takes focus when a dialog opens or the choice changes.
    let shown: string | null = null;
    afterRenderEffect(() => {
      const dialog = this.store.dialog();
      const mode = !dialog ? null : dialog.kind === 'create' ? `create:${dialog.create}` : 'remove';
      if (mode !== null && mode !== shown) {
        const first = mode === 'remove' ? 'button[type="submit"]' : 'input.text';
        this.host.querySelector<HTMLElement>(first)?.focus();
      }
      shown = mode;
    });
    // The picked row stays in view as the arrows move it.
    afterRenderEffect(() => {
      const dialog = this.store.dialog();
      if (dialog?.kind !== 'create' || dialog.create) return;
      this.host.querySelector('.row.active')?.scrollIntoView({ block: 'nearest' });
    });
  }
}
