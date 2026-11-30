import { Service, inject } from '@angular/core';
import { Commands } from '../commands/commands';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';

/**
 * Open settings (Ctrl+,, the gear, the palette): the Settings window, shown
 * or brought forward, or the modal when the temporary switch asks for it
 * (spec §27).
 */
@Service()
export class SettingsOpener {
  private readonly commands = inject(Commands);
  private readonly hooks = inject(UiCommandHooks);

  async open(): Promise<void> {
    let opened = false;
    try {
      opened = await this.commands.openSettingsWindow();
    } catch {
      // The window could not be made: the modal still works.
    }
    if (!opened) this.hooks.dialog.set('settings');
  }
}
