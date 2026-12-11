import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  signal,
} from '@angular/core';

import { PlacedAction } from '../commands/commands';
import { Icon } from '../icon/icon';
import { ActionFace } from '../icon/action-face-view';
import { Tooltip } from '../tooltip/tooltip';
import { OperationStore } from '../operation/operation-store';
import { prefillHint } from '../operation/operation-text';
import { ActionStarter } from '../runs/action-starter';
import { MenuStore } from '../menus/menu-store';
import { RunStore, buttonTooltip } from '../runs/run-store';
import { fitCount } from '../runs/toolbar-fit';
import { CommitBoxStore } from './commit-box-store';
import { fieldLines, subjectOverflow } from './commit-text';

/** The space between the row's buttons, in pixels; `.box-actions` uses the same `gap`. */
const GAP = 4;

/**
 * The commit box pane (spec §17), two rows that take only the height they
 * need: the message field, growing from 1 line to 8, then the button row.
 * The row holds the subject-length counter, the `commit-box` actions as
 * compact buttons laid out as each says, and Commit. Actions that don't fit
 * go into a ⋯ menu, the right end first; Commit always keeps its label.
 */
@Component({
  selector: 'app-commit-box',
  imports: [Icon, ActionFace, Tooltip],
  host: { 'data-ui': 'commit-box', 'aria-label': 'Commit box', '(window:resize)': 'fit()' },
  template: `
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
    <textarea
      class="message"
      [rows]="lines()"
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
    <footer class="bar">
      @if (overflow(); as length) {
        <span class="counter" appTooltip="Subject length; keep it to 72 or fewer">{{
          length
        }}</span>
      }
      <div class="box-actions">
        @for (action of box.actions().slice(0, shown()); track action.id) {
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
        @if (shown() < box.actions().length) {
          <button
            class="box-action more"
            type="button"
            data-ui="commit-more"
            aria-haspopup="menu"
            aria-label="More actions"
            appTooltip="More actions"
            (click)="openMore($event)"
          >
            ⋯
          </button>
        }
      </div>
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
    <!-- Every action at full width, out of sight, so the row knows what fits. -->
    <div class="measure" aria-hidden="true" inert>
      @for (action of box.actions(); track action.id) {
        <span class="box-action">
          <app-action-face [action]="action" />
          @if (action.untrusted) {
            <span class="repo-tag">repo</span>
          }
        </span>
      }
      <span class="box-action more">⋯</span>
    </div>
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
      position: relative;
      /* The out-of-sight measure row is as wide as every action together. */
      overflow: hidden;
      display: flex;
      flex-direction: column;
      gap: var(--gap);
      min-height: 0;
      padding: var(--gap);
    }
    .message {
      flex: none;
      resize: none;
      /* Past 8 lines the field scrolls (spec §17.1). */
      overflow-y: auto;
      padding: 5px 8px;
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
      color: var(--muted);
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
    .box-actions {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 4px;
      overflow: hidden;
    }
    .measure {
      position: absolute;
      top: 0;
      left: 0;
      display: flex;
      visibility: hidden;
      pointer-events: none;
    }
    .counter {
      color: var(--muted);
      font: 12px var(--mono);
    }
    .box-action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      gap: 6px;
      min-width: 20px;
      height: 20px;
      padding: 0 7px;
      border: 0;
      border-radius: var(--radius);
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
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 20px;
      padding: 0 12px;
      margin-left: 4px;
      white-space: nowrap;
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
  private readonly menus = inject(MenuStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The field's height in lines: it grows with the text, up to 8 (spec §17.1). */
  protected readonly lines = computed(() =>
    this.box.text.filling() ? 1 : fieldLines(this.box.text.text()),
  );

  /** How many actions show as buttons; the rest are in the ⋯ menu. */
  protected readonly shown = signal(Infinity);

  constructor() {
    // Fit again when the actions, the counter or a run's button change.
    afterRenderEffect(() => {
      this.box.actions();
      this.overflow();
      this.runs.active();
      this.runs.cancelArmed();
      this.fit();
    });
    if (typeof ResizeObserver !== 'undefined') {
      // The pane, and action faces whose icons arrive late.
      const observer = new ResizeObserver(() => this.fit());
      inject(DestroyRef).onDestroy(() => observer.disconnect());
      afterNextRender(() => {
        observer.observe(this.host);
        const measure = this.host.querySelector('.measure');
        if (measure) observer.observe(measure);
      });
    }
  }

  protected readonly placeholder = computed(() => {
    const filling = this.box.text.filling();
    return filling ? `Running ${filling.label}…` : 'Commit message';
  });
  protected readonly overflow = computed(() => subjectOverflow(this.box.text.text()));
  protected readonly commitTip = computed(() => {
    const reason = this.box.commitReason();
    return reason ? `Commit (Ctrl+Enter)\n${reason}` : 'Commit (Ctrl+Enter)';
  });

  /** Reads the width each action takes and the width left for them. */
  protected fit(): void {
    const row = this.host.querySelector<HTMLElement>('.box-actions');
    const measured = [...this.host.querySelectorAll<HTMLElement>('.measure > .box-action')].map(
      (element) => element.getBoundingClientRect().width,
    );
    const more = measured.pop();
    if (!row || more === undefined) return;
    // A row not laid out (hidden by a snippet, say) has nothing to fit.
    if (row.clientWidth === 0) return this.shown.set(Infinity);
    this.shown.set(fitCount(measured, row.clientWidth, GAP, more));
  }

  /** The ⋯ menu: the actions that don't fit, greyed out and run as their buttons would. */
  protected openMore(event: MouseEvent): void {
    const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const actions = this.box
      .actions()
      .slice(this.shown())
      .map((action) => ({ ...action, greyed: this.box.reason(action) }));
    void this.menus.open(
      { x: button.left, y: button.bottom + 4 },
      'commit-box',
      { kind: 'nothing' },
      [],
      { actions },
    );
  }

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
