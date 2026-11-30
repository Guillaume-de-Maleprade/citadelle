import { TestBed } from '@angular/core/testing';
import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { APP_WINDOW } from '../app-window';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { UiCommands } from '../keyboard/ui-commands';
import { ActionsListStore } from './actions-list-store';
import { SettingsStore } from './settings-store';
import { SettingsWindow } from './settings-window';

async function settle(): Promise<void> {
  TestBed.tick();
  await new Promise((resolve) => setTimeout(resolve));
  TestBed.tick();
}

describe('Settings in its own window', () => {
  describe('from the main window', () => {
    it('opens the Settings window, and no modal, with Open settings', async () => {
      const mock = new MockCommands();
      mock.settingsWindow = true;
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });

      await TestBed.inject(UiCommands).run('settings');

      expect(mock.calls).toContain('openSettingsWindow');
      expect(TestBed.inject(UiCommandHooks).dialog()).toBeNull();
    });

    it('opens the modal when the temporary switch asks for it', async () => {
      const mock = new MockCommands();
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });

      await TestBed.inject(UiCommands).run('settings');

      expect(TestBed.inject(UiCommandHooks).dialog()).toBe('settings');
    });

    it("opens the Actions list when the Settings window's link asks for it", async () => {
      const mock = new MockCommands();
      TestBed.configureTestingModule({ providers: provideMockCommands(mock) });
      TestBed.inject(ActionsListStore);
      await settle();

      mock.emitShowActionsList();

      expect(TestBed.inject(UiCommandHooks).dialog()).toBe('actions');
    });
  });

  describe('the window itself', () => {
    let mock: MockCommands;
    let host: HTMLElement;

    beforeEach(async () => {
      mock = new MockCommands();
      mock.commandLine = { folder: 'C:\\Citadelle', onPath: false, alias: false };
      TestBed.configureTestingModule({
        providers: [...provideMockCommands(mock), { provide: APP_WINDOW, useValue: 'settings' }],
      });
      const fixture = TestBed.createComponent(SettingsWindow);
      host = fixture.nativeElement;
      document.body.append(host);
      await settle();
    });

    afterEach(() => host.remove());

    it('has the title bar and the sections, with focus on the selected section', () => {
      expect(host.querySelector('app-title-bar')?.textContent).toContain('Settings');
      expect(host.querySelector('[aria-label="Settings"]')).toBeNull();
      expect(document.activeElement?.textContent?.trim()).toBe('Appearance');
      expect(mock.calls).toEqual(expect.arrayContaining(['loadConfig', 'loadSnippets']));
    });

    it('closes with Esc', () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(mock.calls).toContain('closeWindow');
    });

    it('opens the Actions list in the main window', async () => {
      await TestBed.inject(SettingsStore).openActionsList();

      expect(mock.calls).toContain('showActionsList');
      expect(TestBed.inject(UiCommandHooks).dialog()).toBeNull();
    });

    it('reads the command line again and focuses the section list each time it is shown', async () => {
      (document.activeElement as HTMLElement | null)?.blur();
      mock.commandLine = { folder: 'C:\\Citadelle', onPath: true, alias: false };

      mock.emitSettingsShown();
      await settle();

      expect(TestBed.inject(SettingsStore).commandLine()?.onPath).toBe(true);
      expect(document.activeElement?.getAttribute('role')).toBe('tab');
    });
  });
});
