import { Component, OnInit, computed, inject } from '@angular/core';

import { CommitDetailsPane } from './commit-details/commit-details';
import { ConfigStore } from './config-store';
import { Divider } from './divider/divider';
import { HistoryList } from './history-list/history-list';
import { WORKING_DIR } from './history-list/history-selection';
import { Icon } from './icon/icon';
import { LayoutStore } from './layout-store';
import { RepoStore } from './repo-store';
import { ThemeStore } from './theme';
import { TitleBar } from './title-bar/title-bar';
import { ZonesPane } from './zones/zones-pane';
import { ZonesStore } from './zones/zones-store';

/** The history | right side divider's name in app state, and its default share. */
const HISTORY_DIVIDER = 'history';
const HISTORY_DEFAULT = 0.42;

@Component({
  selector: 'app-root',
  imports: [TitleBar, HistoryList, CommitDetailsPane, ZonesPane, Divider, Icon],
  template: `
    <app-title-bar
      [repoName]="store.repoName()"
      [theme]="config.theme()"
      (openFolder)="store.openFolder()"
      (toggleTheme)="config.toggleTheme()"
    />
    <main class="body">
      @if (store.gitProblem(); as problem) {
        <section class="card message" role="alert">{{ problem }}</section>
      } @else if (store.repo()) {
        <app-history-list
          class="card history"
          [style.flex-basis.%]="historyShare() * 100"
          [commits]="store.commits()"
          [counts]="store.counts()"
          [selection]="store.selection()"
          [complete]="store.historyComplete()"
          (selectionChange)="store.select($event)"
          (loadMore)="store.loadMore()"
          (openDetails)="focusDetails()"
        />
        <app-divider
          (move)="layout.previewShare(HISTORY_DIVIDER, $event)"
          (release)="layout.setShare(HISTORY_DIVIDER, $event)"
          (reset)="layout.resetShare(HISTORY_DIVIDER)"
        />
        @if (workingDirSelected()) {
          <app-zones-pane class="card" />
        } @else {
          <app-commit-details
            class="card"
            [details]="store.details()"
            [loading]="store.detailsSha() !== null"
            [placeholder]="detailsPlaceholder()"
            (selectParent)="store.selectSha($event)"
          />
        }
      } @else if (store.gitChecked()) {
        <section class="card empty">
          <button class="primary" type="button" (click)="store.openFolder()">Open a repo</button>
        </section>
      }
    </main>
    <div class="toasts">
      @for (error of config.errors(); track error.file) {
        <div class="toast" role="alert">
          <div class="toast-body">
            <strong>Config error</strong>
            <pre>{{ error.message }}</pre>
          </div>
        </div>
      }
      @if (config.saveError(); as message) {
        <div class="toast" role="alert">
          <pre class="toast-body">{{ message }}</pre>
          <button type="button" aria-label="Dismiss" (click)="config.dismissSaveError()">
            <app-icon name="close" />
          </button>
        </div>
      }
      @if (zones.failure(); as failure) {
        <div class="toast" role="alert">
          <div class="toast-body">
            <strong>Not staged</strong>
            <pre>{{ failure }}</pre>
          </div>
          <button type="button" aria-label="Dismiss" (click)="zones.dismissFailure()">
            <app-icon name="close" />
          </button>
        </div>
      }
      @if (store.toast(); as toast) {
        <div class="toast" role="status">
          <span class="toast-body">{{ toast }}</span>
          <button type="button" aria-label="Dismiss" (click)="store.dismissToast()">
            <app-icon name="close" />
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
    app-zones-pane.card {
      display: flex;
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
  // Applies the app default theme to the document from the first frame on;
  // ConfigStore then sets the one from [settings].
  protected readonly theme = inject(ThemeStore);
  protected readonly config = inject(ConfigStore);
  protected readonly layout = inject(LayoutStore);
  protected readonly zones = inject(ZonesStore);
  protected readonly HISTORY_DIVIDER = HISTORY_DIVIDER;

  protected readonly historyShare = computed(() =>
    this.layout.share(HISTORY_DIVIDER, HISTORY_DEFAULT),
  );
  /** The working-directory row selected: the right side shows the changes pane (§12). */
  protected readonly workingDirSelected = computed(() =>
    this.store.selection().rows.has(WORKING_DIR),
  );

  /** What the right side says when no single commit is selected. */
  protected readonly detailsPlaceholder = computed(() => {
    const count = this.store.selectedShas().length;
    return count > 1 ? `${count} commits selected` : 'Select a commit to see its details';
  });

  /** Enter in the history moves focus into the commit details (spec §14). */
  protected focusDetails(): void {
    document.querySelector<HTMLElement>('app-commit-details')?.focus();
  }

  ngOnInit(): void {
    void this.store.start();
    void this.config.start();
    void this.layout.start();
  }
}
