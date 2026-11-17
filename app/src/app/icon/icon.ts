import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { IconName, iconSvg } from './icon-set';

/**
 * One icon from the Crest set (spec §13.4): `<app-icon name="push" />`.
 * Draws in `currentColor` with the duotone layer in a soft accent; size it
 * with `font-size` or `width`/`height` on the host (16 px by default).
 */
@Component({
  selector: 'app-icon',
  template: '',
  host: { '[innerHTML]': 'svg()' },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      width: 16px;
      height: 16px;
    }
    :host ::ng-deep svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    :host ::ng-deep .duo {
      fill: var(--accent);
      stroke: none;
      opacity: 0.22;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();

  // The markup is our own constant data, never user input.
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly svg = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(iconSvg(this.name())),
  );
}
