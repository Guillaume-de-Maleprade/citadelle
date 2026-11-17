import { Component, OnInit, effect, inject } from '@angular/core';

import { ConfigStore } from './config-store';
import { HistoryList } from './history-list/history-list';
import { RepoStore } from './repo-store';
import { TitleBar } from './title-bar/title-bar';

@Component({
  selector: 'app-root',
  imports: [TitleBar, HistoryList],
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
        <app-history-list class="card" [commits]="store.commits()" />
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
          <button type="button" aria-label="Dismiss" (click)="config.dismissSaveError()">✕</button>
        </div>
      }
      @if (store.toast(); as toast) {
        <div class="toast" role="status">
          <span class="toast-body">{{ toast }}</span>
          <button type="button" aria-label="Dismiss" (click)="store.dismissToast()">✕</button>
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
      padding: 0 5px 5px;
    }
    .card {
      flex: 1;
      min-width: 0;
      background: var(--panel);
      border-radius: 9px;
      box-shadow: var(--shadow);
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
    .primary {
      border: 0;
      border-radius: 999px;
      padding: 8px 20px;
      background: var(--accent);
      color: var(--on-accent);
      font: inherit;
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
      border-radius: 9px;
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
      border: 0;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
  `,
})
export class App implements OnInit {
  protected readonly store = inject(RepoStore);
  protected readonly config = inject(ConfigStore);

  constructor() {
    // The theme lives on <html> so the tokens in styles.css follow it (spec §13.5).
    effect(() => {
      document.documentElement.dataset['theme'] = this.config.theme();
    });
  }

  ngOnInit(): void {
    void this.store.start();
    void this.config.start();
  }
}
