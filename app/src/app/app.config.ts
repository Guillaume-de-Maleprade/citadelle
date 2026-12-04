import {
  ApplicationConfig,
  DOCUMENT,
  DestroyRef,
  ErrorHandler,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { ErrorLog } from './error-log';
import { blockNativeMenu } from './menus/native-menu';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Uncaught errors go to the log file too (#192).
    { provide: ErrorHandler, useClass: ErrorLog },
    // Both windows: Citadelle's own menus or none, never the WebView's (#191).
    provideAppInitializer(() => {
      inject(DestroyRef).onDestroy(blockNativeMenu(inject(DOCUMENT)));
    }),
  ],
};
