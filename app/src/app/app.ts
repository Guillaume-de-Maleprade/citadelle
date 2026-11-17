import { Component, OnInit, inject } from '@angular/core';

import { HistoryList } from './history-list/history-list';
import { RepoStore } from './repo-store';
import { TitleBar } from './title-bar/title-bar';

@Component({
  selector: 'app-root',
  imports: [TitleBar, HistoryList],
  template: `
    <app-title-bar [repoName]="store.repoName()" (openFolder)="store.openFolder()" />
    <main class="body">
      @if (store.gitProblem(); as problem) {
        <section class="card message" role="alert">{{ problem }}</section>
      } @else if (store.repo()) {
        <app-history-list
          class="card"
          [commits]="store.commits()"
          [counts]="store.counts()"
          [selection]="store.selection()"
          [complete]="store.historyComplete()"
          (selectionChange)="store.selection.set($event)"
          (loadMore)="store.loadMore()"
        />
      } @else if (store.gitChecked()) {
        <section class="card empty">
          <button class="primary" type="button" (click)="store.openFolder()">Open a repo</button>
        </section>
      }
    </main>
    @if (store.toast(); as toast) {
      <div class="toast" role="status">
        <span>{{ toast }}</span>
        <button type="button" aria-label="Dismiss" (click)="store.dismissToast()">✕</button>
      </div>
    }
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
    .toast {
      position: fixed;
      right: 16px;
      bottom: 16px;
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: 420px;
      padding: 10px 14px;
      border-radius: 9px;
      border-left: 4px solid var(--del-text);
      background: var(--panel);
      box-shadow: var(--shadow);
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

  ngOnInit(): void {
    void this.store.start();
  }
}
