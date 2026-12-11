import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { CurrentSelection } from '../current-selection';

import { visibleChips } from '../history-list/chip-filter';
import { Commands, CommitDetails, FileDiff, PlacedAction, RefChip } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { DiffColumn, DiffPane } from '../diff/diff-pane';
import { DiffViewToggle } from '../diff/diff-view-toggle';
import { WrapToggle } from '../diff/wrap-toggle';
import { CollapseAllToggle } from '../diff/collapse-all-toggle';
import { DiffCollapse } from '../diff/collapse';
import { isTextField } from '../keyboard/keymap';
import { wantsNativeMenu } from '../menus/native-menu';
import { FileDiffCard } from '../diff/file-diff';
import { StatsChip } from '../diff/stats-chip';
import { Icon } from '../icon/icon';
import { absoluteDate } from '../relative-time';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { RunStore, buttonTooltip } from '../runs/run-store';
import { ActionFace } from '../icon/action-face-view';
import { Tooltip } from '../tooltip/tooltip';

/**
 * The commit details pane (spec §15): the selected commit's header, then one
 * card per changed file. Commit content never refreshes; its action buttons
 * follow config, trust and the open repo.
 */
@Component({
  selector: 'app-commit-details',
  providers: [DiffPane],
  imports: [
    ActionFace,
    CollapseAllToggle,
    DiffColumn,
    DiffViewToggle,
    FileDiffCard,
    Icon,
    StatsChip,
    Tooltip,
    WrapToggle,
  ],
  host: {
    'data-ui': 'commit-details',
    tabindex: '-1',
    'aria-label': 'Commit details',
    '(keydown)': 'onKey($event)',
    '(contextmenu)': 'onMenu($event)',
  },
  template: `
    @if (details(); as commit) {
      <nav class="actions" aria-label="Commit actions">
        @for (action of actions(); track action.id) {
          <button
            type="button"
            data-ui="action"
            [attr.data-ui-greyed]="runs.reason(action) !== null ? '' : null"
            [class.greyed]="runs.reason(action) !== null"
            [attr.aria-disabled]="runs.reason(action) !== null"
            [attr.aria-label]="action.layout === 'icon-only' ? action.label : null"
            [appTooltip]="tip(action)"
            (click)="start(action)"
          >
            <app-action-face [action]="action" />
            @if (action.untrusted) {
              <span class="repo-tag">repo</span>
            }
          </button>
        }
      </nav>
      <header class="header">
        <div class="title">
          <h2 class="subject">{{ commit.subject }}</h2>
        </div>
        @if (body()) {
          <pre class="body">{{ body() }}</pre>
        }
        <dl class="meta">
          <dt>Author</dt>
          <dd>
            {{ commit.author.name }} <span class="muted">&lt;{{ commit.author.email }}&gt;</span>
            <span class="muted">· {{ absoluteDate(commit.author.time) }}</span>
          </dd>
          <dt>Committer</dt>
          <dd>
            {{ commit.committer.name }}
            <span class="muted">&lt;{{ commit.committer.email }}&gt;</span>
            <span class="muted">· {{ absoluteDate(commit.committer.time) }}</span>
          </dd>
          <dt>SHA</dt>
          <dd class="sha-row">
            <code class="sha">{{ commit.sha }}</code>
            <button
              class="icon-button"
              type="button"
              appTooltip="Copy SHA"
              aria-label="Copy SHA"
              (click)="copy(commit.sha)"
            >
              <app-icon [name]="copied() ? 'check' : 'copy'" />
            </button>
          </dd>
          @if (commit.parents.length) {
            <dt>{{ commit.parents.length === 1 ? 'Parent' : 'Parents' }}</dt>
            <dd>
              @for (parent of commit.parents; track parent) {
                <button
                  class="parent"
                  type="button"
                  [appTooltip]="parent"
                  (click)="selectParent.emit(parent)"
                >
                  {{ parent.slice(0, 7) }}
                </button>
              }
            </dd>
          }
          @if (chips().length) {
            <dt>Refs</dt>
            <dd>
              @for (ref of chips(); track ref.kind + ref.name) {
                <span
                  class="ref-chip {{ ref.kind }}"
                  data-ui="ref-chip"
                  [class.current]="ref.kind === 'local' && ref.head"
                  [attr.data-ui-current]="ref.kind === 'local' && ref.head ? '' : null"
                  (contextmenu)="onRefMenu($event, ref)"
                  >{{ ref.name }}</span
                >
              }
            </dd>
          }
        </dl>
      </header>
      <div class="files-bar">
        <app-stats-chip [files]="commit.files" />
        <span class="tools">
          <app-collapse-all-toggle [files]="commit.files" />
          <app-wrap-toggle />
          <app-diff-view-toggle />
        </span>
      </div>
      <section class="files" aria-label="Changed files" appDiffColumn>
        @for (file of commit.files; track file.path) {
          <app-file-diff
            [file]="file"
            (headerClick)="selectFile(file)"
            (headerMenu)="fileMenu.emit({ event: $event, file })"
          />
        } @empty {
          <div class="note">No changed files</div>
        }
      </section>
    } @else if (loading()) {
      <div class="note">Loading…</div>
    } @else if (placeholder()) {
      <div class="note">{{ placeholder() }}</div>
    }
  `,
  styles: `
    :host {
      display: block;
      overflow: auto;
      outline: none;
    }
    .header {
      padding: 14px 16px 10px;
      border-bottom: 1px solid var(--line);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 10px 16px;
      border-bottom: 1px solid var(--line);
    }
    .actions button {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel2);
      color: var(--text);
      cursor: pointer;
    }
    .actions .greyed {
      opacity: 0.45;
      cursor: default;
    }
    .repo-tag {
      font-size: 10px;
      color: var(--muted);
    }
    .files-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      height: 28px;
      padding: 0 16px;
      border-bottom: 1px solid var(--line);
    }
    .tools {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .subject {
      margin: 0 0 6px;
      font-size: 17px;
      font-weight: 600;
    }
    .body {
      margin: 0 0 10px;
      font: inherit;
      white-space: pre-wrap;
      color: var(--text);
    }
    .meta {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 4px 12px;
      margin: 0;
    }
    dt {
      color: var(--muted);
    }
    dd {
      margin: 0;
      min-width: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .muted {
      color: var(--muted);
    }
    .sha {
      font-size: 12px;
      user-select: all;
    }
    .icon-button {
      display: inline-flex;
      padding: 2px;
      border: 0;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .icon-button:hover,
    .parent:hover {
      color: var(--accent);
    }
    .parent {
      padding: 0 6px;
      border: 1px solid var(--line);
      background: var(--panel2);
      font-family: var(--mono);
      font-size: 12px;
      cursor: pointer;
    }
    .files {
      display: flex;
      flex-direction: column;
      gap: var(--gap);
      padding: var(--gap);
    }
    .note {
      padding: 16px;
      color: var(--muted);
    }
  `,
})
export class CommitDetailsPane {
  private readonly selection = inject(CurrentSelection);
  private readonly commands = inject(Commands);
  private readonly config = inject(ConfigStore);
  private readonly repos = inject(RepoStore);
  private readonly starter = inject(ActionStarter);
  protected readonly runs = inject(RunStore);
  private readonly collapse = inject(DiffCollapse);
  private readonly placed = signal<{ sha: string; actions: PlacedAction[] } | null>(null);
  protected readonly actions = computed(() => {
    const placed = this.placed();
    return placed?.sha === this.details()?.sha ? (placed?.actions ?? []) : [];
  });

  constructor() {
    effect((onCleanup) => {
      const sha = this.details()?.sha;
      this.config.actions();
      this.repos.repo();
      this.repos.head();
      this.placed.set(null);
      let current = true;
      onCleanup(() => {
        current = false;
      });
      if (!sha) return;
      void this.commands
        .placeActions('commit', { kind: 'commits', shas: [sha] })
        .then((actions) => {
          if (current) this.placed.set({ sha, actions });
        })
        .catch(() => {
          if (current) this.placed.set(null);
        });
    });
  }

  /** Pane keys: Shift+← collapses every file, Shift+→ expands them all (spec §15). */
  protected onKey(event: KeyboardEvent): void {
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.isComposing ||
      isTextField(event.target)
    )
      return;
    if (!event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    this.collapse.in(null).setAll(this.details()?.files ?? [], event.key === 'ArrowLeft');
    event.preventDefault();
  }

  protected start(action: PlacedAction): void {
    const sha = this.details()?.sha;
    if (sha) void this.starter.request('commit', action, { kind: 'commits', shas: [sha] });
  }

  protected tip(action: PlacedAction): string {
    return buttonTooltip(action, this.runs.reason(action));
  }

  protected selectFile(file: FileDiff): void {
    this.selection.set(
      { kind: 'files', files: [file.path], sha: this.details()?.sha ?? null },
      'details',
    );
  }
  readonly details = input.required<CommitDetails | null>();
  readonly loading = input(false);
  /** The full names of the refs the history shows; only their chips show, `null` shows every chip. */
  readonly shownRefs = input<readonly string[] | null>(null);
  /** The commit's chips: those of shown refs and HEAD's branch (spec §14). */
  protected readonly chips = computed(() => {
    const refs = this.details()?.refs ?? [];
    const shown = this.shownRefs();
    return shown ? visibleChips(refs, shown) : refs;
  });
  /** Shown when no single commit is selected. */
  readonly placeholder = input<string | null>(null);

  /** A parent SHA was clicked: select that commit (spec §15). */
  readonly selectParent = output<string>();
  /** Right-click anywhere in the pane a ref chip or file header doesn't claim:
   * the `commit` menu for this commit (spec §6.2). */
  readonly commitMenu = output<MouseEvent>();
  /** Right-click on a ref chip. */
  readonly refMenu = output<{ event: MouseEvent; ref: RefChip }>();
  /** Right-click on a file header: the `file` menu with `${sha}` filled (spec §15). */
  readonly fileMenu = output<{ event: MouseEvent; file: FileDiff }>();

  protected readonly absoluteDate = absoluteDate;
  protected readonly copied = signal(false);
  /** The message after its subject line. */
  protected readonly body = computed(() => {
    const message = this.details()?.message ?? '';
    const newline = message.indexOf('\n');
    return newline < 0 ? '' : message.slice(newline + 1).trim();
  });

  protected onMenu(event: MouseEvent): void {
    if (!this.details() || wantsNativeMenu(event)) return;
    event.preventDefault();
    this.commitMenu.emit(event);
  }

  protected onRefMenu(event: MouseEvent, ref: RefChip): void {
    event.preventDefault();
    event.stopPropagation();
    this.refMenu.emit({ event, ref });
  }

  protected async copy(sha: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(sha);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1200);
    } catch {
      // The SHA text stays selectable by hand.
    }
  }
}
