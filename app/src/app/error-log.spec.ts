import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { appConfig } from './app.config';
import { MockCommands, provideMockCommands } from './commands/mock-commands';

/** An `unhandledrejection` as the browser fires it (jsdom has no PromiseRejectionEvent). */
function rejection(reason: unknown): Event {
  const event = new Event('unhandledrejection', { cancelable: true });
  Object.assign(event, { reason, promise: Promise.resolve() });
  return event;
}

describe('frontend error log', () => {
  let mock: MockCommands;

  beforeEach(() => {
    mock = new MockCommands();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, ...provideMockCommands(mock)],
    });
    TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('logs a thrown error with its stack', () => {
    const error = new Error('the tree is gone');
    window.dispatchEvent(new ErrorEvent('error', { error, cancelable: true }));
    // The test environment reports this error twice, so only the lines' content is checked.
    const logged = mock.calls.filter((call) => call.startsWith('logFrontendError'));
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.every((call) => call.includes('Error: the tree is gone'))).toBe(true);
  });

  it('logs an unhandled promise rejection', () => {
    window.dispatchEvent(rejection('no repo'));
    expect(mock.calls).toContain('logFrontendError no repo');
  });
});
