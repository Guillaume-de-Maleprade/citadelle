import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { APP_WINDOW } from './app/app-window';
import { SettingsWindow } from './app/settings/settings-window';

/** Set by the backend before the page loads, in the Settings window only: twin of
 * `SETTINGS_SCRIPT` in `crates/citadelle-app/src/window.rs`. */
const settings = (window as { __CITADELLE_WINDOW__?: string }).__CITADELLE_WINDOW__ === 'settings';

(settings
  ? bootstrapApplication(SettingsWindow, {
      providers: [...appConfig.providers, { provide: APP_WINDOW, useValue: 'settings' }],
    })
  : bootstrapApplication(App, appConfig)
).catch((err) => console.error(err));
