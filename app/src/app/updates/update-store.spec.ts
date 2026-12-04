import { TestBed } from '@angular/core/testing';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { UpdateStore } from './update-store';

describe('UpdateStore', () => {
  let mock: MockCommands;
  let store: UpdateStore;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    store = TestBed.inject(UpdateStore);
  });

  it('shows the prompt with the version and notes when the startup check finds a newer version', async () => {
    mock.update = { version: '0.2.0', notes: 'Faster history' };
    await store.checkAtStartup();
    expect(store.prompt()).toEqual({
      kind: 'available',
      version: '0.2.0',
      notes: 'Faster history',
    });
  });

  it('shows nothing when the startup check finds no newer version', async () => {
    mock.update = null;
    await store.checkAtStartup();
    expect(store.prompt()).toBeNull();
  });

  it('stays silent when the startup check fails', async () => {
    mock.update = new Error('error sending request');
    await store.checkAtStartup();
    expect(store.prompt()).toBeNull();
  });

  it('reports "up to date" when Check for updates finds no newer version', async () => {
    mock.update = null;
    await store.check();
    expect(store.prompt()).toEqual({ kind: 'up-to-date' });
  });

  it('reports the error when Check for updates fails', async () => {
    mock.update = new Error('error sending request');
    await store.check();
    expect(store.prompt()).toEqual({ kind: 'failed', message: 'error sending request' });
  });

  it('shows the update prompt when Check for updates finds a newer version', async () => {
    mock.update = { version: '0.2.0', notes: null };
    await store.check();
    expect(store.prompt()).toEqual({ kind: 'available', version: '0.2.0', notes: null });
  });

  it('closes the prompt on Later, without installing', async () => {
    mock.update = { version: '0.2.0', notes: null };
    await store.checkAtStartup();
    store.later();
    expect(store.prompt()).toBeNull();
    expect(mock.calls).not.toContain('installUpdate');
  });

  it('installs the update on Install and restart', async () => {
    mock.update = { version: '0.2.0', notes: null };
    await store.checkAtStartup();
    await store.install();
    expect(mock.calls).toContain('installUpdate');
  });

  it('keeps the prompt and shows why when the install fails, e.g. a bad signature', async () => {
    mock.update = { version: '0.2.0', notes: null };
    mock.installError = 'signature verification failed';
    await store.checkAtStartup();
    await store.install();
    expect(store.prompt()).toEqual({ kind: 'available', version: '0.2.0', notes: null });
    expect(store.installError()).toBe('signature verification failed');
    expect(store.installing()).toBe(false);
  });

  it('runs Check for updates when the Settings window asks for it', async () => {
    mock.update = null;
    mock.emitShowUpdateCheck();
    await new Promise((resolve) => setTimeout(resolve));
    expect(store.prompt()).toEqual({ kind: 'up-to-date' });
  });
});
