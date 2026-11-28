import { Component, computed, inject } from '@angular/core';

import { PlacedAction } from '../commands/commands';
import { Icon } from '../icon/icon';
import { ActionFace } from '../icon/action-face-view';
import { Tooltip } from '../tooltip/tooltip';
import { OperationStore } from '../operation/operation-store';
import { prefillHint } from '../operation/operation-text';
import { ActionStarter } from '../runs/action-starter';
import { RunStore, buttonTooltip } from '../runs/run-store';
import { CommitBoxStore } from './commit-box-store';
import { subjectOverflow } from './commit-text';

/**
 * The commit box pane (spec §17): the message field, the `commit-box`
 * actions as small buttons laid out as each says, and Commit.
 */
@Component({
  selector: 'app-commit-box',
  imports: [Icon, ActionFace, Tooltip],
  host: { 'data-ui': 'commit-box', 'aria-label': 'Commit box' },
  template: `
    <textarea
      class="message"
      rows="1"
      spellcheck="false"
      aria-label="Commit message"
      [class.filling]="box.text.filling() !== null"
      [class.prefilled]="box.text.prefilled()"
      [readOnly]="box.text.filling() !== null"
      [placeholder]="placeholder()"
      [value]="box.text.filling() ? '' : box.text.text()"
      (input)="box.text.set($any($event.target).value)"
      (keydown.control.enter)="$event.preventDefault(); box.commit()"
      (keydown.control.z)="undo($event)"
    ></textarea>
    @if (box.text.prefilled() && operation.operation(); as op) {
      <p class="prefill-hint">
        @for (segment of prefillHint(op); track $index) {
          @if (segment.code) {
            <code>{{ segment.text }}</code>
          } @else {
            {{ segment.text }}
          }
        }
      </p>
    }
    <footer class="bar">
      @if (overflow(); as length) {
        <span class="counter" appTooltip="Subject length; keep it to 72 or fewer">{{
          length
        }}</span>
      }
      <span class="spacer"></span>
      @for (action of box.actions(); track action.id) {
        @if (runningHere(action)) {
          <button
            class="box-action running"
            type="button"
            data-ui="action"
            data-ui-running
            [class.armed]="runs.cancelArmed()"
            [appTooltip]="
              runs.cancelArmed() ? 'Click again to stop the run' : 'Cancel ' + action.label
            "
            (click)="runs.cancel()"
          >
            @if (runs.cancelArmed()) {
              Click again to stop
            } @else {
              <span class="spinner" aria-hidden="true"></span>
              <span class="sr-only">Cancel {{ action.label }}</span>
            }
          </button>
        } @else {
          <button
            class="box-action"
            type="button"
            data-ui="action"
            [attr.data-ui-greyed]="box.reason(action) !== null ? '' : null"
            [class.greyed]="box.reason(action) !== null"
            [attr.aria-disabled]="box.reason(action) !== null"
            [attr.aria-label]="action.layout === 'icon-only' ? action.label : null"
            [appTooltip]="tip(action)"
            (click)="run(action)"
          >
            <app-action-face [action]="action" />
            @if (action.untrusted) {
              <span class="repo-tag">repo</span>
            }
          </button>
        }
      }
      <button
        class="primary commit"
        type="button"
        data-ui="commit-button"
        [attr.data-ui-greyed]="box.commitReason() !== null ? '' : null"
        [class.greyed]="box.commitReason() !== null"
        [attr.aria-disabled]="box.commitReason() !== null"
        [appTooltip]="commitTip()"
        (click)="box.commit()"
      >
        <app-icon name="git-commit-horizontal" />
        Commit
      </button>
    </footer>
  `,
  styles: `
    .repo-tag {
      padding: 0 6px;
      border-radius: 999px;
      background: var(--warn-soft);
      color: var(--warn);
      font-size: 11px;
      font-weight: 600;
    }
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--gap);
      min-height: 0;
      padding: var(--gap);
    }
    .message {
      flex: 1;
      /* Exactly one line, padding and border included. */
      min-height: calc(13px * 1.45 + 18px);
      resize: none;
      padding: 8px 10px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel2);
      color: var(--text);
      font: 13px/1.45 var(--font);
      outline: none;
    }
    .message:focus {
      border-color: var(--accent);
    }
    .message.prefilled {
      border-color: var(--warn);
    }
    .prefill-hint {
      margin: 0;
      color: var(--warn);
      font-size: 12px;
    }
    .message::placeholder {
      color: var(--muted);
    }
    .message.filling {
      opacity: 0.6;
      cursor: progress;
    }
    .bar {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .spacer {
      flex: 1;
    }
    .counter {
      color: var(--muted);
      font: 12px var(--mono);
    }
    .box-action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-width: 28px;
      height: 28px;
      padding: 0 6px;
      border: 0;
      background: transparent;
      color: var(--text);
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    .box-action:hover {
      background: var(--panel2);
    }
    .box-action.armed {
      padding: 0 10px;
      border-radius: 999px;
      background: var(--del-text);
      color: #fff;
      white-space: nowrap;
    }
    .greyed {
      opacity: 0.45;
      cursor: default;
    }
    .box-action.greyed:hover {
      background: transparent;
    }
    .commit {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: 4px;
    }
    .spinner {
      width: 12px;
      height: 12px;
      border: 2px solid var(--accent);
      border-right-color: transparent;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class CommitBox {
  protected readonly box = inject(CommitBoxStore);
  protected readonly operation = inject(OperationStore);
  protected readonly prefillHint = prefillHint;
  protected readonly runs = inject(RunStore);
  private readonly starter = inject(ActionStarter);

  protected readonly placeholder = computed(() => {
    const filling = this.box.text.filling();
    return filling ? `Running ${filling.label}…` : 'Commit message';
  });
  protected readonly overflow = computed(() => subjectOverflow(this.box.text.text()));
  protected readonly commitTip = computed(() => {
    const reason = this.box.commitReason();
    return reason ? `Commit (Ctrl+Enter)\n${reason}` : 'Commit (Ctrl+Enter)';
  });

  protected runningHere(action: PlacedAction): boolean {
    return this.runs.active()?.actionId === action.id;
  }

  protected run(action: PlacedAction): void {
    if (this.box.reason(action) !== null) return;
    void this.starter.request('commit-box', action, { kind: 'nothing' });
  }

  protected tip(action: PlacedAction): string {
    return buttonTooltip(action, this.box.reason(action));
  }

  /** Ctrl+Z right after a message run brings back the text it replaced (spec §17.3). */
  protected undo(event: Event): void {
    if (this.box.text.undo()) event.preventDefault();
  }
}
