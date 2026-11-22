import { Component, OnDestroy, computed, inject, signal } from '@angular/core';

import { PlacedAction } from '../commands/commands';
import { Icon } from '../icon/icon';
import { ActionFace } from '../icon/action-face-view';
import { Tooltip } from '../tooltip/tooltip';
import { CurrentSelection } from '../current-selection';
import { MenuStore } from '../menus/menu-store';
import { ActionStarter } from './action-starter';
import { RunStore, buttonTooltip } from './run-store';

/**
 * The toolbar actions in the top bar (spec §20): one button per action, laid
 * out as it says, in place order; greyed-out buttons stay with their reason in
 * the tooltip. While a run goes, the run indicator follows them (spec §9.2).
 */
@Component({
  selector: 'app-toolbar',
  imports: [Icon, ActionFace, Tooltip],
  host: { 'data-ui': 'toolbar' },
  template: `
    @for (action of runs.toolbar(); track action.id) {
      <button
        class="action"
        type="button"
        data-ui="action"
        [attr.data-ui-greyed]="runs.reason(action) !== null ? '' : null"
        [class.greyed]="runs.reason(action) !== null"
        [attr.aria-disabled]="runs.reason(action) !== null"
        [class.icon-only]="action.layout === 'icon-only'"
        [attr.aria-label]="action.layout === 'icon-only' ? action.label : null"
        [appTooltip]="tip(action)"
        (click)="start(action)"
        (contextmenu)="openEntry($event, action)"
      >
        <app-action-face [action]="action" />
        @if (action.untrusted) {
          <span class="repo-tag">repo</span>
        }
      </button>
    }
    @if (runs.active(); as active) {
      <span class="indicator" role="status">
        <button
          class="progress"
          type="button"
          title="Open the Run log on this run"
          (click)="runs.openLog(active.runId)"
        >
          <span class="spinner" aria-hidden="true"></span>
          <span>{{ active.label }}</span>
          <span class="elapsed">{{ elapsed() }}</span>
        </button>
        <button
          class="cancel"
          type="button"
          [class.armed]="runs.cancelArmed()"
          [title]="runs.cancelArmed() ? 'Click again to stop the run' : 'Cancel the run'"
          (click)="runs.cancel()"
        >
          @if (runs.cancelArmed()) {
            Click again to stop
          } @else {
            <app-icon name="close" />
            <span class="sr-only">Cancel</span>
          }
        </button>
      </span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      overflow: hidden;
    }
    .action {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 10px;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--text);
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    .action.icon-only {
      padding: 0 6px;
    }
    .action:hover {
      background: var(--panel2);
    }
    .action.greyed {
      opacity: 0.45;
      cursor: default;
    }
    .action.greyed:hover {
      background: transparent;
    }
    .repo-tag {
      padding: 0 6px;
      border-radius: 999px;
      background: var(--warn-soft);
      color: var(--warn);
      font-size: 11px;
      font-weight: 600;
    }
    .indicator {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      margin-left: 6px;
      padding: 2px;
      border-radius: 999px;
      background: var(--accent-soft);
    }
    .indicator button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 24px;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--text);
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    .progress {
      padding: 0 10px;
    }
    .elapsed {
      color: var(--muted);
      font: 12px var(--mono);
    }
    .cancel {
      padding: 0 6px;
      color: var(--muted);
    }
    .cancel:hover {
      background: var(--panel2);
    }
    .cancel.armed {
      padding: 0 10px;
      background: var(--del-text);
      color: #fff;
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
export class Toolbar implements OnDestroy {
  protected readonly runs = inject(RunStore);
  private readonly selection = inject(CurrentSelection);
  private readonly starter = inject(ActionStarter);
  private readonly menus = inject(MenuStore);

  private readonly now = signal(Date.now());
  private readonly ticker = setInterval(() => this.now.set(Date.now()), 1000);

  /** Time elapsed in the run going: "12 s", "3:05". */
  protected readonly elapsed = computed(() => {
    const active = this.runs.active();
    if (!active) return '';
    const seconds = Math.max(0, Math.floor((this.now() - active.startedAt) / 1000));
    if (seconds < 60) return `${seconds} s`;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });

  ngOnDestroy(): void {
    clearInterval(this.ticker);
  }

  /** Clicking a toolbar action starts a run on the current selection (spec §9.1, §20). */
  protected start(action: PlacedAction): void {
    void this.starter.request('toolbar', action, this.selection.snapshot());
  }

  /** Right-click: Edit action…, Disable, Duplicate…, New toolbar action… (spec §33.1). */
  protected openEntry(event: MouseEvent, action: PlacedAction): void {
    event.preventDefault();
    event.stopPropagation();
    void this.menus.openEntry(
      { x: event.clientX, y: event.clientY },
      action,
      'toolbar',
      this.selection.snapshot(),
    );
  }

  protected tip(action: PlacedAction): string {
    return buttonTooltip(action, this.runs.reason(action));
  }

}
