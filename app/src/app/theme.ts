import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';

export type Theme = 'dark' | 'light';

/**
 * The app default (spec §13.5), until `ConfigStore` reads `[settings] theme`.
 * Twin of `Theme::default()` in `crates/citadelle-core/src/model.rs`.
 */
export const DEFAULT_THEME: Theme = 'dark';

/**
 * The current theme, mirrored onto `<html data-theme>` where the Crest tokens
 * in styles.css pick it up.
 */
@Injectable({ providedIn: 'root' })
export class ThemeStore {
  private readonly current = signal<Theme>(DEFAULT_THEME);
  readonly theme = this.current.asReadonly();

  constructor() {
    const root = inject(DOCUMENT).documentElement;
    effect(() => {
      root.dataset['theme'] = this.current();
    });
  }

  set(theme: Theme): void {
    this.current.set(theme);
  }

  toggle(): void {
    this.current.update((theme) => (theme === 'dark' ? 'light' : 'dark'));
  }
}
