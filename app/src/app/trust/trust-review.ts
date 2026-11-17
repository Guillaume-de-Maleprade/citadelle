import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { TrustStore } from './trust-store';

/**
 * The trust review (spec §8), a modal dialog: every action of the repo file
 * with its full command, overrides marked, then the diff against the latest
 * trusted version when there is one. Trust, Ignore, Cancel; Esc cancels.
 */
@Component({
  selector: 'app-trust-review',
  host: { '(document:keydown.escape)': 'trust.review() && trust.cancel()' },
  template: `
    @if (trust.review(); as review) {
      <div class="backdrop" (pointerdown)="$event.target === $event.currentTarget && trust.cancel()">
        <section class="dialog" role="dialog" aria-modal="true" aria-label="Review repo file">
          <h2>Review repo file</h2>
          <p class="note">
            Trusting lets these actions run and their overrides take effect, until the file
            changes.
          </p>
          <ul class="actions">
            @for (action of review.actions; track action.id) {
              <li>
                <div class="head">
                  <strong>{{ action.label || action.id }}</strong>
                  <span class="id">{{ action.id }}</span>
                  @if (action.isOverride) {
                    <span class="tag">override</span>
                  }
                </div>
                @if (action.command !== null) {
                  <code class="command">{{ action.command }}</code>
                } @else {
                  <span class="keeps">Keeps its command</span>
                }
              </li>
            } @empty {
              <li class="keeps">No actions</li>
            }
          </ul>
          @if (review.diff; as diff) {
            <div class="diff-block">
              <span class="title">Changes since the version you last trusted</span>
              <pre class="diff">@for (line of diff; track $index) {<span [class]="line.kind"><span class="sign">{{ sign(line.kind) }}</span>{{ line.text }}
</span>}</pre>
            </div>
          }
          @if (trust.error(); as error) {
            <p class="error" role="alert">{{ error }}</p>
          }
          <div class="buttons">
            <button type="button" class="secondary" (click)="trust.cancel()">Cancel</button>
            <button type="button" class="secondary" (click)="trust.ignore()">Ignore</button>
            <button type="button" class="primary" (click)="trust.trust()">Trust</button>
          </div>
        </section>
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
      background: rgb(0 0 0 / 0.35);
    }
    .dialog {
      width: min(640px, calc(100vw - 32px));
      max-height: calc(100vh - 64px);
      overflow: auto;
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
    .note,
    .keeps,
    .title,
    .id {
      margin: 0;
      color: var(--muted);
      font-size: 12px;
    }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .actions li {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .head {
      display: flex;
      align-items: baseline;
      gap: 8px;
    }
    .id {
      font-family: var(--mono);
    }
    .tag {
      padding: 0 6px;
      border-radius: 999px;
      background: var(--warn-soft);
      color: var(--warn);
      font-size: 11px;
      font-weight: 600;
    }
    .command {
      padding: 6px 8px;
      border-radius: 6px;
      background: var(--panel2);
      font: 12px var(--mono);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .diff-block {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .diff {
      margin: 0;
      padding: 6px 0;
      border: 1px solid var(--line);
      border-radius: 6px;
      font: 12px var(--mono);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .diff > span {
      display: block;
      padding: 0 8px;
    }
    .diff .added {
      background: var(--add);
      color: var(--add-text);
    }
    .diff .removed {
      background: var(--del);
      color: var(--del-text);
    }
    .sign {
      display: inline-block;
      width: 1.5ch;
      user-select: none;
    }
    .error {
      margin: 0;
      color: var(--del-text);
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
      color: var(--on-accent);
      font-weight: 600;
    }
  `,
})
export class TrustReview {
  protected readonly trust = inject(TrustStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // Cancel takes focus when the review opens: trusting is never one Enter away.
    let shown = false;
    afterRenderEffect(() => {
      const open = this.trust.review() !== null;
      if (open && !shown) this.host.querySelector<HTMLElement>('.secondary')?.focus();
      shown = open;
    });
  }

  protected sign(kind: 'same' | 'removed' | 'added'): string {
    return kind === 'added' ? '+' : kind === 'removed' ? '-' : ' ';
  }
}
