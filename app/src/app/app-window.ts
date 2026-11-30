import { InjectionToken } from '@angular/core';

/**
 * Which native window this frontend runs in: the main window or the Settings
 * window. Twin of `AppWindow` and the window labels in
 * `crates/citadelle-app/src/window.rs`.
 */
export type AppWindowKind = 'main' | 'settings';

/**
 * The window this frontend runs in. `main.ts` provides `settings` in the
 * Settings window (spec §27), where no CSS snippet applies and links go
 * through the main window.
 */
export const APP_WINDOW = new InjectionToken<AppWindowKind>('APP_WINDOW', {
  providedIn: 'root',
  factory: () => 'main',
});
