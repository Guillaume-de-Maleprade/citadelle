import { ErrorHandler, Injectable, inject } from '@angular/core';

import { Commands } from './commands/commands';

/**
 * Sends every uncaught frontend error to the log file (#192): errors Angular
 * catches, and the thrown errors and unhandled promise rejections that
 * `provideBrowserGlobalErrorListeners` hands it. Still prints to the console.
 */
@Injectable()
export class ErrorLog implements ErrorHandler {
  private readonly commands = inject(Commands);

  handleError(error: unknown): void {
    console.error(error);
    // A log that cannot be written must not raise a second error.
    this.commands.logFrontendError(logLine(error)).catch(() => undefined);
  }
}

/** An error's stack (which starts with its name and message), or the value itself. */
function logLine(error: unknown): string {
  if (error instanceof Error) return error.stack ?? `${error.name}: ${error.message}`;
  return String(error);
}
