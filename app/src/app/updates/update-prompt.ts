import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { UpdateStore } from './update-store';

/**
 * The update prompt (#198): a newer version with its release notes and
 * Install and restart / Later, or the result of Check for updates. Esc acts
 * as Later, except while installing. A click outside closes only a result:
 * a stray click must not put an update off until the next launch.
 */
@Component({
  selector: 'app-update-prompt',
  template: `
    @if (store.prompt(); as prompt) {
      <div
        class="backdrop"
        (pointerdown)="
          $event.target === $event.currentTarget && prompt.kind !== 'available' && store.later()
        "
        (keydown.escape)="store.later()"
      >
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-title"
          data-ui="update-prompt"
        >
          @switch (prompt.kind) {
            @case ('available') {
              <h2 id="update-title">Citadelle {{ prompt.version }} is available</h2>
              @if (prompt.notes) {
                <pre class="notes">{{ prompt.notes }}</pre>
              }
              @if (store.installError(); as error) {
                <p class="error">Update not installed: {{ error }}</p>
              }
              <div class="buttons">
                <button
                  type="button"
                  class="secondary"
                  [disabled]="store.installing()"
                  (click)="store.later()"
                >
                  Later
                </button>
                <button
                  type="button"
                  class="primary"
                  [disabled]="store.installing()"
                  (click)="store.install()"
                >
                  {{ store.installing() ? 'Installing…' : 'Install and restart' }}
                </button>
              </div>
            }
            @case ('up-to-date') {
              <h2 id="update-title">Citadelle is up to date</h2>
              <div class="buttons">
                <button type="button" class="primary" (click)="store.later()">OK</button>
              </div>
            }
            @case ('failed') {
              <h2 id="update-title">Couldn't check for updates</h2>
              <p class="error">{{ prompt.message }}</p>
              <div class="buttons">
                <button type="button" class="primary" (click)="store.later()">OK</button>
              </div>
            }
          }
        </div>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 30;
      display: grid;
      place-items: center;
      background: var(--backdrop);
    }
    .dialog {
      width: min(520px, calc(100vw - 32px));
      max-height: calc(100vh - 64px);
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 18px 20px;
      border-radius: var(--radius-lg);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    h2 {
      margin: 0;
      font-size: 15px;
    }
    .notes {
      min-height: 0;
      max-height: 320px;
      overflow: auto;
      margin: 0;
      padding: 8px 10px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel2);
      font: 12px var(--mono);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .error {
      margin: 0;
      color: var(--warn);
      overflow-wrap: anywhere;
    }
    .buttons {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .buttons button {
      height: 30px;
      padding: 0 16px;
      border-radius: 6px;
      font: inherit;
      cursor: pointer;
    }
    .secondary {
      border: 1px solid var(--line);
      background: transparent;
      color: var(--text);
    }
    .primary {
      border: 0;
      background: var(--accent);
      color: #fff;
      font-weight: 600;
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `,
})
export class UpdatePromptDialog {
  protected readonly store = inject(UpdateStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // The primary button takes focus when the prompt opens, so Esc reaches it.
    let shown: string | null = null;
    afterRenderEffect(() => {
      const kind = this.store.prompt()?.kind ?? null;
      if (kind !== null && kind !== shown) {
        this.host.querySelector<HTMLElement>('button.primary')?.focus();
      }
      shown = kind;
    });
  }
}
