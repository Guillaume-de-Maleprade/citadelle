import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from './commands/mock-commands';
import { ThemeStore } from './theme';

describe('ThemeStore', () => {
  let root: HTMLElement;
  let mock: MockCommands;

  beforeEach(() => {
    mock = new MockCommands();
    TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
    root = TestBed.inject(DOCUMENT).documentElement;
    delete root.dataset['theme'];
  });

  async function start(): Promise<ThemeStore> {
    const theme = TestBed.inject(ThemeStore);
    await Promise.resolve();
    TestBed.tick();
    return theme;
  }

  it('starts on the app default, system, and puts the OS theme on the document', async () => {
    mock.osTheme = 'light';
    const theme = await start();

    expect(theme.theme()).toBe('system');
    expect(theme.resolved()).toBe('light');
    expect(root.dataset['theme']).toBe('light');
  });

  it('follows an OS change at once on system, and saves nothing', async () => {
    const theme = await start();
    expect(root.dataset['theme']).toBe('dark');

    mock.emitOsTheme('light');
    TestBed.tick();

    expect(theme.theme()).toBe('system');
    expect(root.dataset['theme']).toBe('light');
    expect(mock.calls.filter((call) => call.startsWith('setSettings'))).toEqual([]);
  });

  it('keeps an explicit light or dark whatever the OS says', async () => {
    const theme = await start();

    theme.set('light');
    TestBed.tick();
    expect(root.dataset['theme']).toBe('light');

    mock.emitOsTheme('light');
    theme.set('dark');
    TestBed.tick();
    expect(root.dataset['theme']).toBe('dark');

    theme.set('system');
    TestBed.tick();
    expect(root.dataset['theme']).toBe('light');
  });

  it('never puts system on the document', async () => {
    const theme = await start();
    theme.set('system');
    TestBed.tick();

    expect(root.dataset['theme']).not.toBe('system');
  });
});
