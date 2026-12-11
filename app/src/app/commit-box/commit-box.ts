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

/** What `fit` measured: the run's button width when one runs, then the others'. */
interface Measured {
  running: number | null;
  others: number[];
  more: number;
}

/**
 * The commit box pane (spec §17), two rows that take only the height they
 * need: the message field, growing from 1 line to 8, then the button row.
 * The row holds the subject-length counter, the `commit-box` actions as
 * compact buttons laid out as each says, and Commit. Actions that don't fit
 * go into a ⋯ menu, the right end first, but a running action keeps its
 * button; Commit always keeps its label.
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
        @for (action of rowActions(); track action.id) {
          @if (runningHere(action)) {
            <button
              class="act box-action running"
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
              class="act box-action"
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
        @if (moreActions().length) {
          <button
            class="act box-action more"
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
    <!-- Every action at full width, out of sight, so the row knows what fits.
         A running action measures as its row button shows it. -->
    <div class="measure" aria-hidden="true" inert>
      @for (action of box.actions(); track action.id) {
        @if (runningHere(action)) {
          <span class="act box-action running" [class.armed]="runs.cancelArmed()">
            @if (runs.cancelArmed()) {
              Click again to stop
            } @else {
              <span class="spinner"></span>
            }
          </span>
        } @else {
          <span class="act box-action">
            <app-action-face [action]="action" />
            @if (action.untrusted) {
              <span class="repo-tag">repo</span>
            }
          </span>
        }
      }
      <span class="act box-action more">⋯</span>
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
    /* The look comes from the shared compact button, .act (spec §16). */
    .box-action {
      justify-content: center;
      flex: none;
      min-width: 20px;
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
    .act.greyed:hover {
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

  /**
   * How many actions, the running one left out, show as buttons; the rest
   * are in the ⋯ menu.
   */
  private readonly shown = signal(Infinity);
  /** The action whose run goes in this repo, if it is a commit box action. */
  private readonly running = computed(
    () => this.box.actions().find((action) => this.runningHere(action)) ?? null,
  );
  /** The row's buttons, in place order: a running action always keeps its
   * button, so its spinner and two-click Cancel stay in reach (spec §17.3). */
  protected readonly rowActions = computed(() => {
    const running = this.running();
    let count = 0;
    return this.box.actions().filter((action) => action === running || count++ < this.shown());
  });
  /** The actions in the ⋯ menu. */
  protected readonly moreActions = computed(() => {
    const row = new Set(this.rowActions());
    return this.box.actions().filter((action) => !row.has(action));
  });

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

  /**
   * Reads the width each action takes and the width left for them. A
   * running action's button is always in the row, so its width comes off
   * first.
   */
  protected fit(): void {
    const row = this.host.querySelector<HTMLElement>('.box-actions');
    const measured = this.measure();
    if (!row || !measured) return;
    // A row not laid out (hidden by a snippet, say) has nothing to fit.
    if (row.clientWidth === 0) return this.shown.set(Infinity);
    const reserved = measured.running === null ? 0 : measured.running + GAP;
    this.shown.set(fitCount(measured.others, row.clientWidth - reserved, GAP, measured.more));
  }

  /** The widths of the out-of-sight measure row, `null` before it renders. */
  private measure(): Measured | null {
    const widths = [...this.host.querySelectorAll<HTMLElement>('.measure > .box-action')].map(
      (element) => element.getBoundingClientRect().width,
    );
    const more = widths.pop();
    if (more === undefined) return null;
    const at = this.box.actions().findIndex((action) => this.runningHere(action));
    return {
      running: at < 0 ? null : widths[at],
      others: widths.filter((_, index) => index !== at),
      more,
    };
  }

  /** The ⋯ menu: the actions that don't fit, greyed out and run as their buttons would. */
  protected openMore(event: MouseEvent): void {
    const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const actions = this.moreActions().map((action) => ({
      ...action,
      greyed: this.box.reason(action),
    }));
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
