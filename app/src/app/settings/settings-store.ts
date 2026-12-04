import { Service, computed, inject, signal } from '@angular/core';
import { CommandLineState, Commands, SnippetEntry } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { LayoutStore } from '../layout-store';
import { SnippetsStore } from '../snippets/snippets-store';
import { SettingsSection } from './settings-sections';

/** The Settings window (spec §27): one settings section at a time. */
@Service()
export class SettingsStore {
  readonly config = inject(ConfigStore);
  /** The Diffs section: app state, not config (spec §27). */
  readonly layout = inject(LayoutStore);
  /** The CSS snippets section. */
  readonly snippets = inject(SnippetsStore);
  private readonly commands = inject(Commands);
  readonly error = signal<string | null>(null);
  /** The section shown; kept until the app closes, never saved. */
  readonly section = signal<SettingsSection>('appearance');
  /** What the red strip at the top of the section shows: config and save errors. */
  readonly errors = computed(() => [
    ...[this.error(), this.config.saveError()].filter((error) => error !== null),
    ...this.config.errors().map((error) => error.message),
  ]);

  /** The Command line section (spec §28.3), read each time Settings shows. */
  readonly commandLine = signal<CommandLineState | null>(null);

  /** Add to PATH (`true`) or Remove from PATH. */
  setOnPath(on: boolean): Promise<void> {
    return this.writeCommandLine(() => this.commands.setOnPath(on));
  }

  /** Also add `cit` (`true`), or remove it. */
  setCitAlias(on: boolean): Promise<void> {
    return this.writeCommandLine(() => this.commands.setCitAlias(on));
  }

  /** Reads the Command line section's state: each time Settings opens or shows. */
  async readCommandLine(): Promise<void> {
    try {
      this.commandLine.set(await this.commands.commandLineState());
    } catch (error) {
      this.error.set(String(error));
    }
  }

  private async writeCommandLine(write: () => Promise<CommandLineState>): Promise<void> {
    this.error.set(null);
    try {
      this.commandLine.set(await write());
    } catch (error) {
      this.error.set(String(error));
    }
  }

  /** A snippet's switch: enables or disables it. */
  toggleSnippet(snippet: SnippetEntry): Promise<void> {
    return this.snippets.setEnabled(snippet.name, !snippet.enabled);
  }

  /** A dragged snippet row dropped at `to`: the new precedence order. */
  dropSnippet(from: number, to: number): Promise<void> {
    return this.snippets.move(from, to);
  }

  /** The Suspend all snippets switch. */
  toggleSuspended(): Promise<void> {
    return this.snippets.setSuspended(!this.snippets.suspended());
  }

  /**
   * The Actions section's Open actions list: a dialog in the main window,
   * which the backend brings forward.
   */
  async openActionsList(): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.showActionsList();
    } catch (error) {
      this.error.set(String(error));
    }
  }

  /** Settings' Licenses link (§27): the third-party notices file. */
  async openLicenses(): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.openLicenses();
    } catch (error) {
      this.error.set(String(error));
    }
  }

  /** Settings' Open log folder (#192): the log file a user sends when something breaks. */
  async openLogFolder(): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.openLogFolder();
    } catch (error) {
      this.error.set(String(error));
    }
  }

  async openFile(id: string | null): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.openConfigFile(id);
    } catch (error) {
      this.error.set(String(error));
    }
  }
}
