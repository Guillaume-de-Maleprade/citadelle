import { Service, computed, inject, signal } from '@angular/core';

import {
  Commands,
  ConfigFileError,
  ConfigView,
  DateLocale,
  GraphWidth,
  TimeFormat,
} from './commands/commands';
import { DateStyle, dateStyle } from './history-list/row-date';
import { Theme, ThemeStore } from './theme';

/**
 * The config as the window sees it (spec §25): settings, actions and the
 * files that currently fail. Every reload replaces it whole and sets the
 * theme from `[settings] theme`.
 */
@Service()
export class ConfigStore {
  private readonly commands = inject(Commands);
  private readonly themes = inject(ThemeStore);

  private readonly view = signal<ConfigView | null>(null);
  /** A settings save that failed, shown as a toast until dismissed. */
  readonly saveError = signal<string | null>(null);

  readonly theme = this.themes.theme;
  readonly actions = computed(() => this.view()?.actions ?? []);
  readonly unreviewedChanges = computed(() => this.view()?.unreviewedChanges ?? {});
  readonly aiActions = computed(() => this.view()?.settings.aiActions ?? false);
  readonly timeFormat = computed<TimeFormat>(() => this.view()?.settings.timeFormat ?? 'system');
  /** The commit graph in the history list; on until the config says otherwise. */
  readonly graph = computed(() => this.view()?.settings.graph ?? true);
  readonly graphWidth = computed<GraphWidth>(() => this.view()?.settings.graphWidth ?? 'per-row');
  /** Merges collapsed in the history list, with the graph on; on until the config says otherwise. */
  readonly collapseMerges = computed(() => this.view()?.settings.collapseMerges ?? true);
  /** The OS regional format, read once at start. */
  private readonly osDateLocale = signal<DateLocale>({ locale: null, hour12: null });
  /** How history dates read: `time_format` over the OS regional format. */
  readonly dateStyle = computed<DateStyle>(() => dateStyle(this.timeFormat(), this.osDateLocale()));
  readonly warnings = computed(() => this.view()?.warnings ?? []);
  /** The ids of the unreviewed actions (spec §32.2). */
  readonly unreviewed = computed<ReadonlySet<string>>(() => new Set(this.view()?.unreviewed));
  /** The open repo's repo file in effect and its trust (spec §8). */
  readonly repoFile = computed(() => this.view()?.repoFile ?? null);
  /**
   * One sticky toast per file that fails to load; it goes away by itself on
   * that file's next successful load.
   */
  readonly errors = computed<ConfigFileError[]>(() => this.view()?.errors ?? []);

  /** Starts following reloads, then loads the config. */
  async start(): Promise<void> {
    await this.commands.onConfigChanged((view) => this.apply(view));
    this.apply(await this.commands.loadConfig());
    this.osDateLocale.set(await this.commands.dateLocale());
  }

  /** Saves the other theme (spec §13.5); the reload applies it. */
  async toggleTheme(): Promise<void> {
    const next: Theme = this.theme() === 'dark' ? 'light' : 'dark';
    await this.setTheme(next);
  }

  async setTheme(theme: Theme): Promise<void> {
    try {
      await this.commands.setTheme(theme);
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  dismissSaveError(): void {
    this.saveError.set(null);
  }

  async toggleAiActions(): Promise<void> {
    await this.setAiActions(!this.aiActions());
  }

  async setAiActions(enabled: boolean): Promise<void> {
    try {
      await this.commands.setAiActions(enabled);
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  async setTimeFormat(format: TimeFormat): Promise<void> {
    try {
      await this.commands.setTimeFormat(format);
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  async setGraph(enabled: boolean): Promise<void> {
    await this.save(() => this.commands.setGraph(enabled));
  }

  async setGraphWidth(width: GraphWidth): Promise<void> {
    await this.save(() => this.commands.setGraphWidth(width));
  }

  async setCollapseMerges(enabled: boolean): Promise<void> {
    await this.save(() => this.commands.setCollapseMerges(enabled));
  }

  /** Runs one settings save; a failure shows until the next save or dismissal. */
  private async save(write: () => Promise<void>): Promise<void> {
    try {
      await write();
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  private apply(view: ConfigView): void {
    this.view.set(view);
    this.themes.set(view.settings.theme);
  }
}
