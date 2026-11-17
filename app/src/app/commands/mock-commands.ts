import {
  Commands,
  Commit,
  CommitDetails,
  ConfigView,
  GitCheck,
  HISTORY_PAGE_SIZE,
  HistoryScope,
  HunkPick,
  Layout,
  Repo,
  Theme,
  WorkingDirChanges,
  WorkingDirCounts,
} from './commands';

/** A config view with defaults and no actions or errors. */
export function configView(changes: Partial<ConfigView> = {}): ConfigView {
  return {
    settings: { theme: 'dark', aiActions: false },
    actions: [],
    errors: [],
    warnings: [],
    ...changes,
  };
}

/**
 * An in-memory `Commands` for tests (spec §10.1): set the fields to shape what
 * the "backend" answers, then read `calls` to see what was asked.
 */
export class MockCommands implements Commands {
  gitCheck: GitCheck = { ok: true, version: '2.49.0' };
  /** The folder the picker returns; `null` acts as a cancelled picker. */
  pickedFolder: string | null = null;
  /** Repos by the path they open from; any other path is not a repo. */
  repos = new Map<string, Repo>();
  /** The open repo's whole history; `historyPage` slices it. */
  history: Commit[] = [];
  /** When set, `historyPage` fails with this message. */
  historyError: string | null = null;
  /** What `workingDirCounts` answers. */
  counts: WorkingDirCounts = { unstaged: 0, staged: 0 };
  /** Commit details by SHA; any other SHA is not a commit. */
  details = new Map<string, CommitDetails>();
  /** What `workingDirChanges` answers. */
  changes: WorkingDirChanges = { unstaged: [], staged: [] };
  /** When set, the next staging write fails with this message (once). */
  writeError: string | null = null;
  /** What `loadLayout` answers; `saveLayout` replaces it. */
  layout: Layout = { dividers: {}, zoneOrientation: 'sideBySide' };
  /** The picks of every `stageHunks` / `unstageHunks` call, in order. */
  picks: HunkPick[][] = [];
  /** What `loadConfig` answers. */
  config: ConfigView = configView();
  /** When set, `setTheme` fails with this message. */
  saveError: string | null = null;
  private configListeners: ((view: ConfigView) => void)[] = [];
  calls: string[] = [];

  /** Acts as the watcher: sends every listener a reloaded config. */
  emitConfig(view: ConfigView): void {
    this.config = view;
    for (const listener of this.configListeners) listener(view);
  }

  async loadConfig(): Promise<ConfigView> {
    this.calls.push('loadConfig');
    return this.config;
  }

  async onConfigChanged(listener: (view: ConfigView) => void): Promise<() => void> {
    this.configListeners.push(listener);
    return () => {
      this.configListeners = this.configListeners.filter((l) => l !== listener);
    };
  }

  async setTheme(theme: Theme): Promise<void> {
    this.calls.push(`setTheme ${theme}`);
    if (this.saveError) throw this.saveError;
  }

  async checkGit(): Promise<GitCheck> {
    this.calls.push('checkGit');
    return this.gitCheck;
  }

  async openRepo(path: string): Promise<Repo> {
    this.calls.push(`openRepo ${path}`);
    const repo = this.repos.get(path);
    if (!repo) throw `Not a Git repo: ${path}`;
    return repo;
  }

  async historyPage(scope: HistoryScope, skip: number): Promise<Commit[]> {
    this.calls.push(`historyPage ${scope.kind} ${skip}`);
    if (this.historyError) throw this.historyError;
    return this.history.slice(skip, skip + HISTORY_PAGE_SIZE);
  }

  async workingDirCounts(): Promise<WorkingDirCounts> {
    this.calls.push('workingDirCounts');
    return this.counts;
  }

  async commitDetails(sha: string): Promise<CommitDetails> {
    this.calls.push(`commitDetails ${sha}`);
    const details = this.details.get(sha);
    if (!details) throw `Not a commit: ${sha}`;
    return details;
  }

  async workingDirChanges(): Promise<WorkingDirChanges> {
    this.calls.push('workingDirChanges');
    return this.changes;
  }

  async stageFiles(paths: string[]): Promise<void> {
    this.write(`stageFiles ${paths.join(',')}`);
  }

  async unstageFiles(paths: string[]): Promise<void> {
    this.write(`unstageFiles ${paths.join(',')}`);
  }

  async stageAll(): Promise<void> {
    this.write('stageAll');
  }

  async unstageAll(): Promise<void> {
    this.write('unstageAll');
  }

  async stageHunks(path: string, untracked: boolean, picks: HunkPick[]): Promise<void> {
    this.picks.push(picks);
    this.write(`stageHunks ${path}${untracked ? ' untracked' : ''}`);
  }

  async unstageHunks(path: string, oldPath: string | null, picks: HunkPick[]): Promise<void> {
    this.picks.push(picks);
    this.write(`unstageHunks ${oldPath ? `${oldPath}->` : ''}${path}`);
  }

  async loadLayout(): Promise<Layout> {
    this.calls.push('loadLayout');
    return this.layout;
  }

  async saveLayout(layout: Layout): Promise<void> {
    this.calls.push('saveLayout');
    this.layout = layout;
  }

  private write(call: string): void {
    this.calls.push(call);
    const error = this.writeError;
    this.writeError = null;
    if (error) throw error;
  }

  async pickFolder(): Promise<string | null> {
    this.calls.push('pickFolder');
    return this.pickedFolder;
  }

  async minimizeWindow(): Promise<void> {
    this.calls.push('minimizeWindow');
  }

  async toggleMaximizeWindow(): Promise<void> {
    this.calls.push('toggleMaximizeWindow');
  }

  async closeWindow(): Promise<void> {
    this.calls.push('closeWindow');
  }
}

/** Provides a `MockCommands` in place of the Tauri one. */
export function provideMockCommands(mock = new MockCommands()) {
  return [{ provide: Commands, useValue: mock }];
}
