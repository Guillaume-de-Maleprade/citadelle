import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { iconMarkup } from './lucide';

/** What a name draws while the full set loads, or when Lucide lacks it. */
const PLAY = iconMarkup('play')!;

/**
 * One Lucide icon (spec §13.4): `<app-icon name="git-fork" />`, by name or
 * alias. Single-tone at Lucide's 2 px stroke, round caps and joins, in
 * `currentColor`. The window's own icons draw at once; any other shows the
 * play triangle until the full set arrives, and so does a name Lucide lacks.
 * Size it with `width`/`height` on the host (16 px).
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
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  /** A Lucide name or alias. */
  readonly name = input.required<string>();

  // The markup is our own constant data (the vendored Lucide file), never user
  // input: an `icon =` value only picks an entry.
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly svg = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(iconMarkup(this.name()) ?? PLAY),
  );
}
