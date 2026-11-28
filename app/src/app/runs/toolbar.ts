import {
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  signal,
} from '@angular/core';

import { BranchTreeStore } from '../branch-tree/branch-tree-store';
import { PlacedAction } from '../commands/commands';
import { Icon } from '../icon/icon';
import { ActionFace } from '../icon/action-face-view';
import { Tooltip } from '../tooltip/tooltip';
import { CurrentSelection } from '../current-selection';
import { MenuStore } from '../menus/menu-store';
import { PaletteStore } from '../palette/palette-store';
import { ActionStarter } from './action-starter';
import { RunStore, buttonTooltip } from './run-store';
import { fitCount } from './toolbar-fit';

/** The space between toolbar buttons, in pixels; `.actions` uses the same `gap`. */
const GAP = 4;

/**
 * The toolbar (spec §12, §20), a row under the title bar: one button per
 * action, laid out as it says, in place order; greyed-out buttons stay with
 * their reason in the tooltip. Actions that don't fit go into a ⋯ menu after
 * the last one shown. The branch tree toggle sits at the left end, before
 * the actions. While a run goes, the run indicator follows them (spec
 * §9.2). The command palette button sits at the right end.
 */
@Component({
  selector: 'app-toolbar',
  imports: [Icon, ActionFace, Tooltip],
  host: { 'data-ui': 'toolbar', '(window:resize)': 'fit()' },
  template: `
    <button
      class="tree-toggle"
      type="button"
      data-ui="branch-tree-toggle"
      [attr.aria-label]="treeToggleLabel()"
      [appTooltip]="treeToggleLabel() + ' (Ctrl+B)'"
      (click)="tree.toggleShown()"
    >
      <app-icon [name]="tree.shown() ? 'panel-left-close' : 'panel-left-open'" />
    </button>
    <div class="actions">
      @for (action of runs.toolbar().slice(0, shown()); track action.id) {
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
      @if (shown() < runs.toolbar().length) {
        <button
          class="action icon-only more"
          type="button"
          data-ui="toolbar-more"
          aria-haspopup="menu"
          aria-label="More actions"
          appTooltip="More actions"
          (click)="openMore($event)"
        >
          ⋯
        </button>
      }
      @if (runs.active(); as active) {
        <span class="indicator" role="status">
          <button
            class="progress"
            type="button"
            appTooltip="Open the Run log on this run"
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
            [appTooltip]="runs.cancelArmed() ? 'Click again to stop the run' : 'Cancel the run'"
            (click)="runs.cancel()"
          >
            @if (runs.cancelArmed()) {
              Click again to stop
            } @else {
              <app-icon name="x" />
              <span class="sr-only">Cancel</span>
            }
          </button>
        </span>
      }
    </div>
    <button
      class="palette-trigger"
      type="button"
      appTooltip="Command palette (Ctrl+P)"
      aria-label="Command palette"
      (click)="palette.show()"
    >
      ⌘ <span>palette</span>
    </button>
    <!-- Every action at full width, out of sight, so the row knows what fits. -->
    <div class="measure" aria-hidden="true" inert>
      @for (action of runs.toolbar(); track action.id) {
        <span class="action" [class.icon-only]="action.layout === 'icon-only'">
          <app-action-face [action]="action" />
          @if (action.untrusted) {
            <span class="repo-tag">repo</span>
          }
        </span>
      }
      <span class="action icon-only more">⋯</span>
    </div>
  `,
  styles: `
    :host {
      position: relative;
      display: flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      /* The out-of-sight measure row is as wide as every action together. */
      overflow: hidden;
      padding: 0 var(--gap);
      background: var(--bg);
    }
    .actions {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 4px;
      overflow: hidden;
    }
    .tree-toggle {
      flex: none;
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--text);
      cursor: pointer;
    }
    .tree-toggle:hover {
      background: var(--panel2);
    }
    .measure {
      position: absolute;
      top: 0;
      left: 0;
      display: flex;
      visibility: hidden;
      pointer-events: none;
    }
    .action {
      flex: none;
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
    .action.more {
      min-width: 28px;
      justify-content: center;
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
    .palette-trigger {
      flex: none;
      display: flex;
      align-items: center;
      gap: 6px;
      border: 0;
      border-radius: 999px;
      padding: 4px 10px;
      background: var(--panel2);
      color: var(--muted);
      font: inherit;
      cursor: pointer;
    }
    .indicator {
      flex: none;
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
  protected readonly tree = inject(BranchTreeStore);
  protected readonly treeToggleLabel = computed(() =>
    this.tree.shown() ? 'Hide branch tree' : 'Show branch tree',
  );
  protected readonly palette = inject(PaletteStore);
  private readonly selection = inject(CurrentSelection);
  private readonly starter = inject(ActionStarter);
  private readonly menus = inject(MenuStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly now = signal(Date.now());
  private readonly ticker = setInterval(() => this.now.set(Date.now()), 1000);

  /** How many actions show as buttons; the rest are in the ⋯ menu. */
  protected readonly shown = signal(Infinity);

  constructor() {
    // Fit again when the actions or the run indicator change, its elapsed time included.
    afterRenderEffect(() => {
      this.runs.toolbar();
      this.runs.active();
      this.runs.cancelArmed();
      this.elapsed();
      this.fit();
    });
    if (typeof ResizeObserver !== 'undefined') {
      // The window, and action faces whose icons arrive late.
      const observer = new ResizeObserver(() => this.fit());
      inject(DestroyRef).onDestroy(() => observer.disconnect());
      afterNextRender(() => {
        observer.observe(this.host);
        const measure = this.host.querySelector('.measure');
        if (measure) observer.observe(measure);
      });
    }
  }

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

  /** Reads the width each action takes and the width left for them. */
  protected fit(): void {
    const row = this.host.querySelector<HTMLElement>('.actions');
    const measured = [...this.host.querySelectorAll<HTMLElement>('.measure > .action')].map(
      (element) => element.getBoundingClientRect().width,
    );
    const more = measured.pop();
    if (!row || more === undefined) return;
    // A row not laid out (hidden by a snippet, say) has nothing to fit.
    if (row.clientWidth === 0) return this.shown.set(Infinity);
    const indicator = row.querySelector<HTMLElement>('.indicator');
    const reserved = indicator
      ? indicator.getBoundingClientRect().width +
        parseFloat(getComputedStyle(indicator).marginLeft) +
        GAP
      : 0;
    this.shown.set(fitCount(measured, row.clientWidth - reserved, GAP, more));
  }

  /** Clicking a toolbar action starts a run on the current selection (spec §9.1, §20). */
  protected start(action: PlacedAction): void {
    void this.starter.request('toolbar', action, this.selection.snapshot());
  }

  /** The ⋯ menu: the actions that don't fit, run as their buttons would. */
  protected openMore(event: MouseEvent): void {
    const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
    void this.menus.open(
      { x: button.left, y: button.bottom + 4 },
      'toolbar',
      this.selection.snapshot(),
      [],
      { actions: this.runs.toolbar().slice(this.shown()) },
    );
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
