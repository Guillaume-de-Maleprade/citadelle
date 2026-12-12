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
        (pointerdown)="$event.target === $event.currentTarget ? store.cancel() : undefined"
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
                <div class="combo">
                  <input
                    id="worktree-branch"
                    class="text"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-controls="worktree-branch-options"
                    autocomplete="off"
                    spellcheck="false"
                    [attr.aria-expanded]="dialog.open"
                    [attr.aria-activedescendant]="
                      dialog.open && dialog.active ? optionId(dialog.active) : null
                    "
                    [placeholder]="store.pickedOption(dialog)?.name ?? 'Type to find a branch'"
                    [value]="dialog.open ? dialog.query : (store.pickedOption(dialog)?.name ?? '')"
                    (focus)="$any($event.target).select()"
                    (click)="store.openList()"
                    (blur)="store.closeList()"
                    (input)="store.type($any($event.target).value)"
                    (keydown.arrowdown)="$event.preventDefault(); store.move(1)"
                    (keydown.arrowup)="$event.preventDefault(); store.move(-1)"
                    (keydown.enter)="store.enter() ? $event.preventDefault() : undefined"
                    (keydown.escape)="store.escape() ? $event.stopPropagation() : undefined"
                  />
                  <app-icon class="caret" name="chevron-down" aria-hidden="true" />
                  @if (dialog.open) {
                    <div
                      class="list"
                      id="worktree-branch-options"
                      role="listbox"
                      aria-label="Branches"
                    >
                      @for (group of store.pickerGroups(); track group.title) {
                        <div role="group" [attr.aria-label]="group.title">
                          <div class="group" aria-hidden="true">{{ group.title }}</div>
                          @for (option of group.options; track option.fullName) {
                            <div
                              class="row"
                              role="option"
                              [id]="optionId(option.fullName)"
                              [class.active]="option.fullName === dialog.active"
                              [class.greyed]="option.worktree !== null"
                              [attr.aria-selected]="option.fullName === dialog.picked"
                              [attr.aria-disabled]="option.worktree !== null"
                              (pointerenter)="store.hover(option)"
                              (pointerdown)="$event.preventDefault()"
                              (click)="store.pick(option)"
                            >
                              <span class="label">{{ option.name }}</span>
                              @if (option.here) {
                                <span class="sub">this worktree</span>
                              } @else if (option.worktree; as folder) {
                                <span class="sub">in worktree {{ folder }}</span>
                              } @else if (option.fullName === dialog.picked) {
                                <app-icon class="check" name="check" />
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
              }
            </div>
            <div class="field">
              <div class="title-row">
                <label class="title" for="worktree-folder">Folder</label>
                @if (dialog.folderEdited) {
                  <button type="button" class="link" (click)="store.resetFolder()">Reset</button>
                }
              </div>
              <input
                id="worktree-folder"
                class="text"
                autocomplete="off"
                spellcheck="false"
                [placeholder]="store.folderHint()"
                [value]="dialog.folder"
                (input)="store.edit({ folder: $any($event.target).value })"
              />
            </div>
            @if (store.shownReason(dialog); as reason) {
              <span class="reason">{{ reason }}</span>
            } @else if (store.summary(dialog); as summary) {
              <span class="summary">{{ summary }}</span>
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
      place-items: start center;
      padding-top: 12vh;
      background: var(--backdrop);
    }
    .dialog {
      width: min(520px, calc(100vw - 32px));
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
    .title-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
    }
    .link {
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--accent);
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    .summary {
      color: var(--muted);
    }
    .combo {
      position: relative;
      display: flex;
      flex-direction: column;
    }
    .combo .text {
      padding-right: 28px;
    }
    .caret {
      position: absolute;
      top: 7px;
      right: 8px;
      color: var(--muted);
      pointer-events: none;
    }
    .list .note {
      padding: 4px 8px;
    }
    .list {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      z-index: 1;
      max-height: 232px;
      overflow-y: auto;
      padding: 2px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel);
      box-shadow: var(--shadow);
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
    // The highlighted row stays in view as the arrows move it.
    afterRenderEffect(() => {
      const dialog = this.store.dialog();
      if (dialog?.kind !== 'create' || !dialog.open) return;
      this.host.querySelector('.row.active')?.scrollIntoView({ block: 'nearest' });
    });
    // An unfocused folder shows its end: the folder name, not the drive.
    afterRenderEffect(() => {
      const dialog = this.store.dialog();
      if (dialog?.kind !== 'create') return;
      const folder = this.host.querySelector<HTMLInputElement>('#worktree-folder');
      if (folder && dialog.folder && document.activeElement !== folder)
        folder.scrollLeft = folder.scrollWidth;
    });
  }
}
