import {
  Component,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';

import { RefChip } from './commands/commands';
import { CommitBox } from './commit-box/commit-box';
import { CommitBoxStore } from './commit-box/commit-box-store';
import { CommitDetailsPane } from './commit-details/commit-details';
import { ConfigStore } from './config-store';
import { SnippetsStore } from './snippets/snippets-store';
import { Divider } from './divider/divider';
import { HistoryList } from './history-list/history-list';
import { Row, WORKING_DIR, click, rightClick } from './history-list/history-selection';
import { Icon } from './icon/icon';
import { loadLucide } from './icon/lucide';
import { LayoutStore } from './layout-store';
import { ContextMenuView } from './menus/context-menu';
import { MenuStore } from './menus/menu-store';
import { OperationBanner } from './operation/operation-banner';
import { BranchTree } from './branch-tree/branch-tree';
import { OperationStore } from './operation/operation-store';
import { ViewSync } from './refresh/view-sync';
import { RepoStore } from './repo-store';
import { ActionDialog } from './runs/action-dialog';
import { folderName } from './switchers/repo-switcher';
import { RunLog } from './runs/run-log';
import { RunStore, selectionOf } from './runs/run-store';
import { Toolbar } from './runs/toolbar';
import { ThemeStore } from './theme';
import { TitleBar } from './title-bar/title-bar';
import { TrustBanner } from './trust/trust-banner';
import { TrustReview } from './trust/trust-review';
import { ZonesPane } from './zones/zones-pane';
import { ZonesStore } from './zones/zones-store';
import { CurrentSelection } from './current-selection';
import { KeyboardStore } from './keyboard/keyboard-store';
import { PaneFocus } from './keyboard/pane-focus';
import { CommandPalette } from './palette/command-palette';
import { PaletteStore } from './palette/palette-store';
import { SettingsDialog } from './settings/settings-dialog';
import { ActionEditor } from './editor/action-editor';
import { TooltipView } from './tooltip/tooltip-view';

/** The history | right side divider's name in app state, and its default share. */
const HISTORY_DIVIDER = 'history';
const HISTORY_DEFAULT = 0.42;
/** The zones | commit box divider's name in app state, and its default share. */
const COMMIT_BOX_DIVIDER = 'commit-box';
const COMMIT_BOX_DEFAULT = 0.78;

@Component({
  selector: 'app-root',
  imports: [
    TitleBar,
    HistoryList,
    CommitDetailsPane,
    ZonesPane,
    CommitBox,
    Divider,
    Icon,
    Toolbar,
    RunLog,
    ContextMenuView,
    ActionDialog,
    CommandPalette,
    SettingsDialog,
    ActionEditor,
    TrustBanner,
    TrustReview,
    OperationBanner,
    BranchTree,
    TooltipView,
  ],
  host: {
    '(document:keydown)': 'keyboard.handle($event)',
    '(window:focus)': 'sync.focused()',
    '(window:blur)': 'sync.blurred()',
  },
  template: `
    <app-title-bar
      [switchers]="store.gitChecked() && !store.gitProblem()"
      [theme]="config.theme()"
      (toggleTheme)="config.toggleTheme()"
    />
    @if (store.repo()) {
      <app-toolbar />
    }
    <app-operation-banner />
    @if (store.repo()) {
      <app-trust-banner />
    }
    <main class="body" data-ui="workspace">
      @if (store.gitProblem(); as problem) {
        <section class="card message" role="alert">{{ problem }}</section>
      } @else if (store.repo()) {
        <app-branch-tree />
        <app-history-list
          class="card history"
          [style.flex-basis.%]="historyShare() * 100"
          [commits]="store.commits()"
          [graph]="store.graph()"
          [scope]="store.scope()"
          (clearScope)="store.returnToHead()"
          (viewAll)="store.viewAll()"
          [counts]="store.counts()"
          [selection]="store.selection()"
          [complete]="store.historyComplete()"
          (selectionChange)="store.select($event)"
          (loadMore)="store.loadMore()"
          (mergeOpen)="store.setMergeOpen($event.sha, $event.open)"
          (openDetails)="focusDetails()"
          (rowMenu)="onRowMenu($event.event, $event.row)"
          (refMenu)="onRefMenu($event.event, $event.ref, $event.row)"
        />
        <app-divider
          (move)="layout.previewShare(HISTORY_DIVIDER, $event)"
          (release)="layout.setShare(HISTORY_DIVIDER, $event)"
          (reset)="layout.resetShare(HISTORY_DIVIDER)"
        />
        @if (workingDirSelected()) {
          <div class="right">
            <app-zones-pane class="card" [style.flex]="'0 0 ' + commitBoxShare() * 100 + '%'" />
            <app-divider
              axis="y"
              (move)="layout.previewShare(COMMIT_BOX_DIVIDER, $event)"
              (release)="layout.setShare(COMMIT_BOX_DIVIDER, $event)"
              (reset)="layout.resetShare(COMMIT_BOX_DIVIDER)"
            />
            <app-commit-box class="card" />
          </div>
        } @else {
          <app-commit-details
            class="card"
            [details]="store.details()"
            [loading]="store.detailsSha() !== null"
            [placeholder]="detailsPlaceholder()"
            (selectParent)="store.selectSha($event)"
            (commitMenu)="onDetailsMenu($event)"
            (refMenu)="onRefMenu($event.event, $event.ref, null)"
            (fileMenu)="onDetailsFileMenu($event.event, $event.file.path)"
          />
        }
      } @else if (store.gitChecked()) {
        <section class="card empty">
          <div class="empty-body">
            <button class="primary" type="button" (click)="store.openFolder()">Open a repo</button>
            @if (store.recent().length) {
              <h2>Recent repos</h2>
              <ul class="recent">
                @for (recent of store.recent(); track recent.path) {
                  <li [class.missing]="recent.missing">
                    <button
                      class="recent-open"
                      type="button"
                      [disabled]="recent.missing"
                      [title]="recent.path"
                      (click)="store.openPath(recent.path)"
                    >
                      <app-icon name="folder-git-2" />
                      <span class="recent-name">{{ folderName(recent.path) }}</span>
                      <span class="recent-path">{{ recent.path }}</span>
                    </button>
                    @if (recent.missing) {
                      <span class="recent-path">Missing</span>
                      <button class="link" type="button" (click)="store.forgetRepo(recent.path)">
                        Remove
                      </button>
                    }
                  </li>
                }
              </ul>
            }
          </div>
        </section>
      }
    </main>
    @if (runs.logOpen()) {
      <app-run-log />
    }
    <app-context-menu />
    <app-command-palette />
    <app-action-dialog />
    <app-trust-review />
    <app-settings-dialog />
    <app-action-editor />
    <app-tooltip />
    <div class="toasts" data-ui="toasts">
      @for (toast of runs.toasts(); track toast.id) {
        @switch (toast.kind) {
          @case ('success') {
            <div class="toast success" data-ui="toast" role="status">
              <span class="toast-body">{{ toast.text }}</span>
              <button type="button" aria-label="Dismiss" (click)="runs.dismiss(toast.id)">
                <app-icon name="x" />
              </button>
            </div>
          }
          @case ('failure') {
            <div class="toast" data-ui="toast" role="alert">
              <div class="toast-body">
                <strong>{{ toast.title }}</strong> · {{ toast.detail }}
                @if (toast.stderrTail.length) {
                  <pre>{{
                    toast.stderrTail.join(
                      '
'
                    )
                  }}</pre>
                }
                @if (toast.hint; as hint) {
                  <p class="hint">{{ hint.text }}</p>
                }
                <div class="toast-actions">
                  @if (toast.runId) {
                    <button type="button" class="link" (click)="runs.openLog(toast.runId)">
                      Show output
                    </button>
                  }
                  @if (toast.hint?.kind === 'ssh') {
                    <button type="button" class="link" (click)="runs.copyCommand(toast.command)">
                      Copy command
                    </button>
                  }
                </div>
              </div>
              <button type="button" aria-label="Dismiss" (click)="runs.dismiss(toast.id)">
                <app-icon name="x" />
              </button>
            </div>
          }
          @case ('lock') {
            <div class="toast" data-ui="toast" role="alert">
              <div class="toast-body">
                <span>{{ toast.text }}</span>
                <div class="toast-actions">
                  <button type="button" class="link" (click)="runs.removeLock(toast.id)">
                    Remove lock
                  </button>
                  <button type="button" class="link" (click)="runs.openLog(toast.runId)">
                    Show output
                  </button>
                </div>
              </div>
              <button type="button" aria-label="Dismiss" (click)="runs.dismiss(toast.id)">
                <app-icon name="x" />
              </button>
            </div>
          }
        }
      }
      @for (error of config.errors(); track error.file) {
        <div class="toast" data-ui="toast" role="alert">
          <div class="toast-body">
            <strong>Config error</strong>
            <pre>{{ error.message }}</pre>
          </div>
        </div>
      }
      @if (config.saveError(); as message) {
        <div class="toast" data-ui="toast" role="alert">
          <pre class="toast-body">{{ message }}</pre>
          <button type="button" aria-label="Dismiss" (click)="config.dismissSaveError()">
            <app-icon name="x" />
          </button>
        </div>
      }
      @if (sync.problem(); as problem) {
        <div class="toast" data-ui="toast" role="alert">
          <span class="toast-body">{{ problem }}</span>
          <button type="button" aria-label="Dismiss" (click)="sync.dismissProblem()">
            <app-icon name="x" />
          </button>
        </div>
      }
      @if (store.toast(); as toast) {
        <div class="toast" data-ui="toast" role="status">
          <span class="toast-body">{{ toast }}</span>
          <button type="button" aria-label="Dismiss" (click)="store.dismissToast()">
            <app-icon name="x" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    .body {
      flex: 1;
      min-height: 0;
      display: flex;
      gap: var(--gap);
      padding: 0 var(--gap) var(--gap);
    }
    .card {
      flex: 1;
      min-width: 0;
    }
    .history {
      flex: 0 0 42%;
    }
    .right {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: var(--gap);
    }
    app-zones-pane.card {
      display: flex;
      min-height: 0;
    }
    app-commit-box.card {
      flex: 1 1 0;
      min-height: 96px;
    }
    .empty,
    .message {
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .message {
      color: var(--warn);
      font-size: 15px;
    }
    .empty-body {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      width: min(520px, 100%);
    }
    .empty h2 {
      align-self: flex-start;
      margin: 12px 0 0;
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .recent {
      align-self: stretch;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .recent li {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .recent li.missing {
      opacity: 0.55;
    }
    .recent-open {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      padding: 0 8px;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .recent-open:hover:not(:disabled) {
      background: var(--panel2);
    }
    .recent-open:disabled {
      cursor: default;
    }
    .recent-name {
      font-weight: 600;
    }
    .recent-path {
      min-width: 0;
      overflow: hidden;
      color: var(--muted);
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .link {
      padding: 0 4px;
      border: 0;
      background: transparent;
      color: var(--accent);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .toasts {
      position: fixed;
      right: 16px;
      bottom: 16px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
    }
    .toast {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      max-width: 520px;
      padding: 10px 14px;
      border-radius: var(--radius-lg);
      border-left: 4px solid var(--del-text);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .toast-body {
      min-width: 0;
    }
    .toast.success {
      border-left-color: var(--add-text);
    }
    .hint {
      margin: 6px 0 0;
      padding: 4px 8px;
      border-left: 3px solid var(--warn);
      border-radius: var(--radius);
      background: var(--warn-soft);
    }
    .toast-actions {
      display: flex;
      gap: 12px;
      margin-top: 6px;
    }
    .toast .link {
      padding: 0;
      color: var(--accent);
      font: inherit;
      font-weight: 600;
    }
    pre {
      margin: 4px 0 0;
      font: 12px var(--mono);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    pre.toast-body {
      margin: 0;
      font-family: var(--font);
    }
    .toast button {
      display: inline-flex;
      padding: 2px;
      border: 0;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
  `,
})
export class App implements OnInit {
  protected readonly store = inject(RepoStore);
  protected readonly operation = inject(OperationStore);
  // Applies the app default theme to the document from the first frame on;
  // ConfigStore then sets the one from [settings].
  protected readonly theme = inject(ThemeStore);
  protected readonly config = inject(ConfigStore);
  private readonly snippets = inject(SnippetsStore);
  protected readonly layout = inject(LayoutStore);
  protected readonly zones = inject(ZonesStore);
  protected readonly HISTORY_DIVIDER = HISTORY_DIVIDER;
  protected readonly COMMIT_BOX_DIVIDER = COMMIT_BOX_DIVIDER;
  protected readonly commitBox = inject(CommitBoxStore);
  protected readonly commitBoxShare = computed(() =>
    this.layout.share(COMMIT_BOX_DIVIDER, COMMIT_BOX_DEFAULT),
  );

  protected readonly historyShare = computed(() =>
    this.layout.share(HISTORY_DIVIDER, HISTORY_DEFAULT),
  );
  /** The working-directory row selected: the right side shows the changes pane (§12). */
  protected readonly workingDirSelected = computed(
    () => this.store.selection().rows.has(WORKING_DIR) && this.store.externalDetailsSha() === null,
  );

  protected readonly runs = inject(RunStore);
  protected readonly sync = inject(ViewSync);
  private readonly menus = inject(MenuStore);
  protected readonly keyboard = inject(KeyboardStore);
  protected readonly palette = inject(PaletteStore);
  private readonly currentSelection = inject(CurrentSelection);
  private readonly paneFocus = inject(PaneFocus);
  protected readonly folderName = folderName;

  constructor() {
    // The full Lucide set is its own chunk: preload it once the first frame
    // is up, so the picker and action icons rarely wait (spec §13.4).
    afterNextRender(() => setTimeout(() => void loadLucide()));
    // The toolbar follows the selection, the config and the open repo.
    effect(() => {
      this.currentSelection.value();
      this.store.repo();
      this.config.actions();
      untracked(() => void this.runs.refreshToolbar());
    });
    // The commit box actions follow the config and the open repo.
    effect(() => {
      this.store.repo();
      this.config.actions();
      untracked(() => void this.commitBox.refreshActions());
    });
    effect(() => {
      const request = this.paneFocus.requested();
      if (!request) return;
      untracked(() => {
        if (request.pane === 'commit') void this.store.select(click(WORKING_DIR));
        requestAnimationFrame(() => {
          const selector = {
            branches: 'app-branch-tree, [data-pane="branches"]',
            history: 'app-history-list',
            details: this.workingDirSelected() ? 'app-zones-pane' : 'app-commit-details',
            commit: 'app-commit-box textarea',
          }[request.pane];
          const pane = document.querySelector<HTMLElement>(selector);
          if (pane) pane.focus();
          else if (request.pane === 'branches') void this.palette.showBranches();
        });
      });
    });
  }

  /** What the right side says when no single commit is selected. */
  protected readonly detailsPlaceholder = computed(() => {
    const count = this.store.selectedShas().length;
    return count > 1 ? `${count} commits selected` : 'Select a commit to see its details';
  });

  /** Enter in the history moves focus into the commit details (spec §14). */
  protected focusDetails(): void {
    this.paneFocus.focus('details');
  }

  ngOnInit(): void {
    void this.sync.start();
    void this.store.start();
    void this.config.start();
    void this.snippets.start();
    void this.layout.start();
    void this.runs.start();
  }

  /**
   * A history row's menu (spec §20): `working` on the working-directory row,
   * else `commit` for the selected commits (a row outside them is selected
   * first), `${shas}` oldest first.
   */
  protected onRowMenu(event: MouseEvent, row: Row): void {
    void this.store.select(rightClick(this.store.selection(), row));
    const at = { x: event.clientX, y: event.clientY };
    if (row === WORKING_DIR) void this.menus.open(at, 'working', { kind: 'nothing' });
    else void this.menus.open(at, 'commit', selectionOf(this.store.selectedShas()));
  }

  /**
   * A ref chip's menu: a branch (local, or remote by its full name) opens
   * the `branch` place with `${branch}` the branch right-clicked; a tag opens
   * the `commit` place for its commit (spec §6.2, §19.4).
   */
  protected onRefMenu(event: MouseEvent, ref: RefChip, row: Row | null): void {
    const sha = row === null ? this.store.details()?.sha : this.store.commits()[row]?.sha;
    if (row !== null) void this.store.select(rightClick(this.store.selection(), row));
    const at = { x: event.clientX, y: event.clientY };
    if (ref.kind === 'tag') {
      if (sha) void this.menus.open(at, 'commit', { kind: 'commits', shas: [sha] });
    } else {
      void this.menus.open(at, 'branch', { kind: 'branch', branch: ref.name });
    }
  }

  /** The commit details' `commit` menu, for the commit shown. */
  protected onDetailsMenu(event: MouseEvent): void {
    const sha = this.store.details()?.sha;
    if (!sha) return;
    const at = { x: event.clientX, y: event.clientY };
    void this.menus.open(at, 'commit', { kind: 'commits', shas: [sha] });
  }

  /** A commit file's `file` menu, `${sha}` filled with the commit shown (spec §15). */
  protected onDetailsFileMenu(event: MouseEvent, path: string): void {
    const sha = this.store.details()?.sha ?? null;
    const at = { x: event.clientX, y: event.clientY };
    void this.menus.open(at, 'file', { kind: 'files', files: [path], sha });
  }
}
