import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Commands, PlacedAction, Selection } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { UiCommands } from '../keyboard/ui-commands';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { fuzzyFilter } from '../runs/fuzzy';
import { RunStore, tooltip } from '../runs/run-store';
import { BranchSwitcherStore } from '../switchers/branch-switcher-store';
import { RepoSwitcherStore } from '../switchers/repo-switcher-store';
import { moveActive } from '../switchers/switcher-list';
import { rankEntries, selectionHeader } from './palette-list';

export interface PaletteEntry {
  id: string;
  label: string;
  description: string | null;
  shortcut: string | null;
  repo: boolean;
  greyed: string | null;
  tip: string;
  run: () => void | Promise<void>;
}

/** The palette owns one frozen selection, one query and its nested pickers.
 * Recents live in memory for this window, never in app state. */
@Service()
export class PaletteStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly selection = inject(CurrentSelection);
  private readonly config = inject(ConfigStore);
  private readonly starter = inject(ActionStarter);
  private readonly runs = inject(RunStore);
  private readonly sync = inject(ViewSync);
  private readonly ui = inject(UiCommands);
  private readonly branches = inject(BranchSwitcherStore);
  private readonly recent = inject(RepoSwitcherStore);
  readonly isOpen = signal(false);
  readonly query = signal('');
  readonly mode = signal<'commands' | 'branches' | 'repos'>('commands');
  readonly active = signal(0);
  readonly recents = signal<string[]>([]);
  readonly loading = signal(false);
  private readonly captured = signal<Selection>({ kind: 'nothing' });
  private readonly actions = signal<PlacedAction[]>([]);
  private readonly branchNames = signal<string[]>([]);
  readonly header = computed(() => selectionHeader(this.captured()));
  readonly pickerReason = computed(() =>
    this.mode() === 'branches' ? this.branches.lockReason() : null,
  );
  private generation = 0;
  private actionGeneration = 0;
  private release: (() => void) | null = null;
  private openedRoot: string | null = null;

  constructor() {
    this.runs.actionStarted.pipe(takeUntilDestroyed()).subscribe(({ id, place }) => {
      if (place === 'palette') this.remember(`action:${id}`);
    });
    effect(() => {
      this.config.actions();
      const root = this.repos.repo()?.root ?? null;
      untracked(() => {
        if (!this.isOpen()) return;
        if (root !== this.openedRoot) this.close();
        else void this.loadActions();
      });
    });
  }

  readonly items = computed((): PaletteEntry[] => {
    if (this.mode() === 'branches') {
      const busy =
        this.branches.lockReason() ??
        (this.branches.checkoutBlocked()
          ? this.runs.active()
            ? `${this.runs.active()!.label} is running`
            : 'Switching branch…'
          : null);
      return fuzzyFilter(this.query(), this.branchNames()).map((branch) => ({
        id: `branch:${branch}`,
        label: branch,
        description: null,
        shortcut: null,
        repo: false,
        greyed: busy,
        tip: busy ?? `Switch to ${branch}`,
        run: () => this.branches.checkout(branch),
      }));
    }
    if (this.mode() === 'repos') {
      const entries: PaletteEntry[] = this.repos.recent().map((repo) => ({
        id: `repo:${repo.path}`,
        label: repo.path,
        description: null,
        shortcut: null,
        repo: false,
        greyed: repo.missing ? 'Missing' : null,
        tip: repo.missing ? 'Missing' : repo.path,
        run: () => this.recent.choose(repo),
      }));
      // Open folder remains reachable even when no recent path matches.
      return [
        ...rankEntries(this.query(), entries, []),
        {
          id: 'folder',
          label: 'Open folder…',
          description: null,
          shortcut: null,
          repo: false,
          greyed: null,
          tip: 'Choose a repository folder',
          run: () => this.recent.openFolder(),
        },
      ];
    }
    const entries: PaletteEntry[] = this.actions()
      .filter((a) => a.enabled && (!a.ai || this.config.aiActions()))
      .map((action) => {
        const greyed = this.runs.reason(action);
        return {
          id: `action:${action.id}`,
          label: action.label,
          description: action.description,
          shortcut: action.shortcut,
          repo: action.layer === 'repo',
          greyed,
          tip: tooltip(action, greyed),
          run: () => this.starter.request('palette', action, this.captured()),
        };
      });
    entries.push(
      ...this.ui.entries().map((command) => ({
        ...command,
        id: `ui:${command.id}`,
        repo: false,
        tip: command.greyed ?? command.label,
      })),
    );
    return rankEntries(this.query(), entries, this.recents());
  });

  async show(): Promise<void> {
    this.branches.close();
    this.recent.close();
    this.openedRoot = this.repos.repo()?.root ?? null;
    this.captured.set(this.selection.snapshot());
    this.mode.set('commands');
    this.query.set('');
    this.active.set(0);
    this.actions.set([]);
    this.isOpen.set(true);
    this.release ??= this.sync.hold();
    await this.loadActions();
  }
  close(): void {
    this.generation++;
    this.actionGeneration++;
    this.isOpen.set(false);
    this.loading.set(false);
    this.release?.();
    this.release = null;
  }
  setQuery(query: string): void {
    this.query.set(query);
    this.active.set(0);
  }
  move(delta: number): void {
    this.active.set(moveActive(this.active(), delta, this.items().length));
  }
  back(): boolean {
    if (this.query() || this.mode() === 'commands') return false;
    this.generation++;
    this.loading.set(false);
    this.mode.set('commands');
    this.active.set(0);
    return true;
  }
  async enter(): Promise<void> {
    const item = this.items()[this.active()];
    if (item) await this.choose(item);
  }
  async choose(entry: PaletteEntry): Promise<void> {
    if (!this.isOpen()) return;
    const current = this.items().find((item) => item.id === entry.id);
    if (!current || current.greyed !== null) return;
    entry = current;
    if (entry.id === 'ui:switch-branch' || entry.id === 'ui:switch-repo') {
      this.remember(entry.id);
      this.mode.set(entry.id === 'ui:switch-branch' ? 'branches' : 'repos');
      this.branchNames.set([]);
      this.setQuery('');
      const generation = ++this.generation;
      this.loading.set(true);
      try {
        if (this.mode() === 'branches') {
          const names = await this.commands.localBranches();
          if (generation === this.generation)
            this.branchNames.set(names.sort((a, b) => a.localeCompare(b)));
        } else await this.repos.loadRecent();
      } catch (error) {
        if (generation === this.generation) this.repos.toast.set(String(error));
      } finally {
        if (generation === this.generation) this.loading.set(false);
      }
      return;
    }
    if (this.mode() === 'commands' && entry.id.startsWith('ui:')) this.remember(entry.id);
    this.close();
    await entry.run();
  }
  private remember(id: string): void {
    this.recents.update((recent) => [id, ...recent.filter((item) => item !== id)].slice(0, 5));
  }
  private async loadActions(): Promise<void> {
    const generation = ++this.actionGeneration;
    if (this.mode() === 'commands') this.loading.set(true);
    try {
      const actions = await this.commands.placeActions('palette', this.captured());
      if (generation === this.actionGeneration) this.actions.set(actions);
    } catch (error) {
      if (generation === this.actionGeneration) this.repos.toast.set(String(error));
    } finally {
      if (generation === this.actionGeneration && this.mode() === 'commands')
        this.loading.set(false);
    }
  }
}
