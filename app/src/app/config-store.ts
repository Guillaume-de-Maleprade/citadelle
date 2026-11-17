import { Service, computed, inject, signal } from '@angular/core';

import { Commands, ConfigFileError, ConfigView, Theme } from './commands/commands';

/**
 * The config as the window sees it (spec §25): settings, actions and the
 * files that currently fail. Every reload replaces it whole.
 */
@Service()
export class ConfigStore {
  private readonly commands = inject(Commands);

  private readonly view = signal<ConfigView | null>(null);
  /** A settings save that failed, shown as a toast until dismissed. */
  readonly saveError = signal<string | null>(null);

  readonly theme = computed<Theme>(() => this.view()?.settings.theme ?? 'dark');
  readonly actions = computed(() => this.view()?.actions ?? []);
  /**
   * One sticky toast per file that fails to load; it goes away by itself on
   * that file's next successful load.
   */
  readonly errors = computed<ConfigFileError[]>(() => this.view()?.errors ?? []);

  /** Starts following reloads, then loads the config. */
  async start(): Promise<void> {
    await this.commands.onConfigChanged((view) => this.view.set(view));
    this.view.set(await this.commands.loadConfig());
  }

  /** Saves the other theme (spec §13.5); the reload applies it. */
  async toggleTheme(): Promise<void> {
    const next: Theme = this.theme() === 'dark' ? 'light' : 'dark';
    try {
      await this.commands.setTheme(next);
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  dismissSaveError(): void {
    this.saveError.set(null);
  }
}
