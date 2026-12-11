import { Service, computed, inject, signal } from '@angular/core';

import {
  Commands,
  ConfigFileError,
  ConfigView,
  DEFAULT_SETTINGS,
  DateLocale,
  GraphGlow,
  GraphWidth,
  HistoryStyle,
  Settings,
  TimeFormat,
} from './commands/commands';
import { DateStyle, dateStyle } from './history-list/row-date';
import { ThemeStore } from './theme';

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
  /** The effective `[settings]`, the defaults until the config first loads. */
  private readonly settings = computed(() => this.view()?.settings ?? DEFAULT_SETTINGS);
  readonly aiActions = computed(() => this.settings().aiActions);
  readonly timeFormat = computed<TimeFormat>(() => this.settings().timeFormat);
  /** Stacked or table rows in the history list (#230). */
  readonly historyStyle = computed<HistoryStyle>(() => this.settings().historyStyle);
  /** The commit graph in the history list. */
  readonly graph = computed(() => this.settings().graph);
  readonly graphWidth = computed<GraphWidth>(() => this.settings().graphWidth);
  readonly graphGlow = computed<GraphGlow>(() => this.settings().graphGlow);
  /** Merges collapsed in the history list, with the graph on. */
  readonly collapseMerges = computed(() => this.settings().collapseMerges);
  readonly branchTreePerRepo = computed(() => this.settings().branchTreePerRepo);
  readonly groupWorktreeTabs = computed(() => this.settings().groupWorktreeTabs);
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

  /**
   * Saves the keys `settings` sets; the change comes back with the reload. A
   * failure shows until the next save or dismissal.
   */
  async set(settings: Partial<Settings>): Promise<void> {
    try {
      await this.commands.setSettings(settings);
      this.saveError.set(null);
    } catch (message) {
      this.saveError.set(String(message));
    }
  }

  dismissSaveError(): void {
    this.saveError.set(null);
  }

  async toggleAiActions(): Promise<void> {
    await this.set({ aiActions: !this.aiActions() });
  }

  private apply(view: ConfigView): void {
    this.view.set(view);
    this.themes.set(view.settings.theme);
  }
}
