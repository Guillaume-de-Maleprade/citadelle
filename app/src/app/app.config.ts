import {
  ApplicationConfig,
  DOCUMENT,
  DestroyRef,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { blockNativeMenu } from './menus/native-menu';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Both windows: Citadelle's own menus or none, never the WebView's (#191).
    provideAppInitializer(() => {
      inject(DestroyRef).onDestroy(blockNativeMenu(inject(DOCUMENT)));
    }),
  ],
};
