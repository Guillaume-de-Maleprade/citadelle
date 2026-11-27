import { Component, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { TrustStore } from './trust-store';

/**
 * The untrusted banner under the toolbar (spec §8): white card, gold left
 * edge, shield icon, "This repo defines N actions — Review".
 */
@Component({
  selector: 'app-trust-banner',
  imports: [Icon],
  template: `
    @if (trust.banner(); as text) {
      <div class="banner" data-ui="trust-banner" role="status">
        <app-icon name="shield-check" />
        <span>{{ text }} —</span>
        <button type="button" class="link" (click)="trust.openReview()">Review</button>
        @if (!trust.review() && trust.error(); as error) {
          <span role="alert">{{ error }}</span>
        }
      </div>
    }
  `,
  styles: `
    .banner {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 var(--gap) var(--gap);
      padding: 8px 14px;
      border-left: 4px solid var(--accent2);
      border-radius: var(--radius-lg);
      background: var(--panel);
      box-shadow: var(--shadow-card);
    }
    app-icon {
      color: var(--accent2);
    }
    .link {
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--accent);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
  `,
})
export class TrustBanner {
  protected readonly trust = inject(TrustStore);
}
