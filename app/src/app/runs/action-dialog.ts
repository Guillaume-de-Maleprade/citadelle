import { Component, ElementRef, afterRenderEffect, inject, linkedSignal } from '@angular/core';

import { Input } from '../commands/commands';
import { ActionStarter } from './action-starter';
import { fuzzyFilter } from './fuzzy';

/** At most this many branches show under a branch input. */
const BRANCHES_SHOWN = 8;

/**
 * The dialog asked before a run (spec §6.4, §9.1): the input dialog, titled
 * with the action's label, every input in one form and the fully resolved
 * command updated as the user types; or the confirm dialog with the label,
 * the confirm message and the resolved command. An unreviewed action's
 * dialog says so (spec §32.2). Run runs; Esc or Cancel aborts.
 */
@Component({
  selector: 'app-action-dialog',
  template: `
    @if (starter.dialog(); as dialog) {
      <div
        class="backdrop"
        (pointerdown)="$event.target === $event.currentTarget ? starter.cancel() : undefined"
      >
        <form
          class="dialog"
          role="dialog"
          data-ui="action-dialog"
          aria-modal="true"
          [attr.aria-label]="dialog.title"
          (submit)="$event.preventDefault(); starter.confirm()"
        >
          <h2>{{ dialog.title }}</h2>
          @if (dialog.unreviewed) {
            <p class="unreviewed" role="note">
              Last changed by an agent and not reviewed yet. Check the command before running it;
              running it marks it reviewed.
            </p>
          }
          @if (dialog.message) {
            <p class="message">{{ dialog.message }}</p>
          }
          @for (input of dialog.inputs; track input.name) {
            <div class="field">
              @switch (input.type) {
                @case ('checkbox') {
                  <label class="check">
                    <input
                      type="checkbox"
                      [checked]="dialog.values[input.name] === true"
                      (change)="set(input, $any($event.target).checked)"
                    />
                    {{ titleOf(input) }}
                  </label>
                }
                @case ('choice') {
                  <span class="title">{{ titleOf(input) }}</span>
                  <div class="choices" role="radiogroup" [attr.aria-label]="titleOf(input)">
                    @for (option of input.options; track option) {
                      <label class="choice">
                        <input
                          type="radio"
                          [name]="input.name"
                          [value]="option"
                          [checked]="dialog.values[input.name] === option"
                          (change)="set(input, option)"
                        />
                        {{ option }}
                      </label>
                    }
                  </div>
                }
                @case ('branch') {
                  <label class="title" [for]="'input-' + input.name">{{ titleOf(input) }}</label>
                  <input
                    class="text"
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="Filter branches"
                    [id]="'input-' + input.name"
                    [value]="dialog.values[input.name]"
                    (input)="set(input, $any($event.target).value)"
                  />
                  <ul class="branches" role="listbox" [attr.aria-label]="titleOf(input)">
                    @for (branch of branchesFor(input, dialog.branches); track branch) {
                      <li
                        role="option"
                        [attr.aria-selected]="dialog.values[input.name] === branch"
                        [class.picked]="dialog.values[input.name] === branch"
                        (click)="pick(input, branch)"
                      >
                        {{ branch }}
                      </li>
                    } @empty {
                      <li class="none">No matching branch</li>
                    }
                  </ul>
                }
                @default {
                  <label class="title" [for]="'input-' + input.name">{{ titleOf(input) }}</label>
                  <input
                    class="text"
                    autocomplete="off"
                    spellcheck="false"
                    [id]="'input-' + input.name"
                    [value]="dialog.values[input.name]"
                    (input)="set(input, $any($event.target).value)"
                  />
                }
              }
            </div>
          }
          <div class="runs">
            <span class="title">Runs</span>
            @if (dialog.command !== null) {
              <code class="command">{{ dialog.command }}</code>
            } @else if (dialog.reason) {
              <span class="reason">{{ dialog.reason }}</span>
            } @else {
              <span class="reason">…</span>
            }
          </div>
          <div class="buttons">
            <button type="button" class="secondary" (click)="starter.cancel()">Cancel</button>
            <button type="submit" class="primary" [disabled]="dialog.command === null">Run</button>
          </div>
        </form>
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
    }
    .unreviewed {
      margin: 0;
      padding: 6px 10px;
      border-left: 3px solid var(--warn);
      border-radius: 4px;
      background: var(--panel2);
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
      flex-wrap: wrap;
      gap: 4px 16px;
    }
    .choice,
    .check {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }
    .branches {
      margin: 0;
      padding: 2px;
      list-style: none;
      border: 1px solid var(--line);
      border-radius: 6px;
    }
    .branches li {
      padding: 3px 8px;
      border-radius: 4px;
      font-family: var(--mono);
      font-size: 12px;
      cursor: pointer;
    }
    .branches li:hover {
      background: var(--panel2);
    }
    .branches li.picked {
      background: var(--accent-soft);
    }
    .branches li.none {
      color: var(--muted);
      cursor: default;
    }
    .runs {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .command {
      padding: 6px 8px;
      border-radius: 6px;
      background: var(--panel2);
      font: 12px var(--mono);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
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
    .primary:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `,
})
export class ActionDialog {
  protected readonly starter = inject(ActionStarter);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** Branch inputs whose text was typed (it filters) rather than picked; reset per dialog. */
  private readonly filtering = linkedSignal<Input[] | undefined, ReadonlySet<string>>({
    source: () => this.starter.dialog()?.inputs,
    computation: () => new Set(),
  });

  constructor() {
    // The first field, or Run, takes focus when the dialog opens; the caret
    // goes after a start value such as a folder's `feat/`.
    let shown = false;
    afterRenderEffect(() => {
      const open = this.starter.dialog() !== null;
      if (open && !shown) {
        const first = this.host.querySelector<HTMLElement>('input, button[type="submit"]');
        first?.focus();
        if (first instanceof HTMLInputElement && first.type === 'text') {
          first.setSelectionRange(first.value.length, first.value.length);
        }
      }
      shown = open;
    });
  }

  protected titleOf(input: Input): string {
    return input.title ?? input.name;
  }

  protected set(input: Input, value: string | boolean): void {
    if (input.type === 'branch') {
      this.filtering.update((names) => new Set([...names, input.name]));
    }
    void this.starter.setValue(input.name, value);
  }

  protected pick(input: Input, branch: string): void {
    this.filtering.update((names) => new Set([...names].filter((name) => name !== input.name)));
    void this.starter.setValue(input.name, branch);
  }

  /** The branches under a branch input: filtered by its text while typing. */
  protected branchesFor(input: Input, branches: string[]): string[] {
    const typed = this.filtering().has(input.name);
    const query = typed ? String(this.starter.dialog()?.values[input.name] ?? '') : '';
    return fuzzyFilter(query, branches).slice(0, BRANCHES_SHOWN);
  }
}
