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

  /** The running version, for the About section; `null` until read. */
  readonly version = signal<string | null>(null);

  constructor() {
    this.commands.appVersion().then(
      (version) => this.version.set(version),
      (error) => this.error.set(String(error)),
    );
  }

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

  private writeCommandLine(write: () => Promise<CommandLineState>): Promise<void> {
    return this.showingError(async () => this.commandLine.set(await write()));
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
  openActionsList(): Promise<void> {
    return this.showingError(() => this.commands.showActionsList());
  }

  /** Settings' Licenses link (§27): the third-party notices file. */
  openLicenses(): Promise<void> {
    return this.showingError(() => this.commands.openLicenses());
  }

  /** Settings' Open log folder (#192): the Log file's folder. */
  openLogFolder(): Promise<void> {
    return this.showingError(() => this.commands.openLogFolder());
  }

  /** Settings' Check for updates (#198): runs in the main window, which shows the result. */
  checkForUpdates(): Promise<void> {
    return this.showingError(() => this.commands.showUpdateCheck());
  }

  openFile(id: string | null): Promise<void> {
    return this.showingError(() => this.commands.openConfigFile(id));
  }

  /** Runs `work` with the error strip cleared, showing on it what `work` throws. */
  private async showingError(work: () => Promise<unknown>): Promise<void> {
    this.error.set(null);
    try {
      await work();
    } catch (error) {
      this.error.set(String(error));
    }
  }
}
