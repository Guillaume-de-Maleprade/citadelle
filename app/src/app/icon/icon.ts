import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { iconMarkup } from './icon-pack';
import { iconSvg } from './built-in-icons';

/**
 * One icon (spec §13.4): `<app-icon name="push" />` from the client's own
 * icons, or `name="lucide:git-fork"` from an icon pack, which loads on first
 * use. Draws in `currentColor`; the client's own icons add the duotone layer
 * in a soft accent, pack icons are single-tone. A name nothing draws shows
 * the play triangle. Size it with `width`/`height` on the host (16 px).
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
  /** A bare name or `pack:name`. */
  readonly name = input.required<string>();

  // The markup is our own constant data (the client's own icons and the vendored
  // pack files), never user input: an `icon =` value only picks an entry.
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly svg = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(iconMarkup(this.name()) ?? iconSvg('run')),
  );
}
