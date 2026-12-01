import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

import { Commands, DEFAULT_THEME, type ResolvedTheme, type Theme } from './commands/commands';

/**
 * The theme setting and the OS light or dark choice, resolved onto
 * `<html data-theme>` (only ever `dark` or `light`) where the Crest tokens in
 * styles.css pick it up. An OS change applies at once and saves nothing.
 */
@Injectable({ providedIn: 'root' })
export class ThemeStore {
  private readonly current = signal<Theme>(DEFAULT_THEME);
  readonly theme = this.current.asReadonly();
  /** The OS choice, seeded from the first-frame guess `index.html` puts on the document. */
  private readonly os: WritableSignal<ResolvedTheme>;
  readonly resolved = computed<ResolvedTheme>(() => {
    const theme = this.current();
    return theme === 'system' ? this.os() : theme;
  });

  constructor() {
    const root = inject(DOCUMENT).documentElement;
    this.os = signal(root.dataset['theme'] === 'light' ? 'light' : 'dark');
    effect(() => {
      root.dataset['theme'] = this.resolved();
    });
    const unsubscribe = inject(Commands).watchOsTheme((theme) => this.os.set(theme));
    inject(DestroyRef).onDestroy(() => void unsubscribe.then((stop) => stop()));
  }

  set(theme: Theme): void {
    this.current.set(theme);
  }
}
