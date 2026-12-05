import {
  EditorFields,
  TestDraft,
  EditorState,
  EditorView,
  ConfigChangeView,
  Commands,
  CommandLineState,
  BranchTreeSnapshot,
  BranchTreeState,
  NewWorktree,
  Removal,
  TreeWrite,
  Commit,
  FileCount,
  CommitDetails,
  ConfigView,
  SnippetCheck,
  SnippetEntry,
  AvailableUpdate,
  SnippetsView,
  snippetStylingOff,
  GitCheck,
  HeadState,
  HISTORY_PAGE_SIZE,
  HistoryScope,
  HunkPick,
  InputValues,
  Layout,
  LaunchPlace,
  Operation,
  OperationStep,
  Place,
  PlacedAction,
  RecentRepo,
  Repo,
  SavedTabs,
  RepoChanged,
  RunEnded,
  RunOutput,
  RunStarted,
  StartRunOptions,
  Selection,
  ResolvedTheme,
  Theme,
  TimeFormat,
  DateLocale,
  GraphGlow,
  GraphWidth,
  HistoryOrder,
  SideChain,
  TrustReviewView,
  WorkingDirChanges,
  WorkingDirCounts,
} from './commands';
import { placedAction, editorViewWith, configView, snippetsView } from './mock-views';

export { placedAction, editorViewWith, configView, snippetsView };

/**
 * An in-memory `Commands` for tests (spec §10.1): set the fields to shape what
 * the "backend" answers, then read `calls` to see what was asked.
 */
export class MockCommands implements Commands {
  tree: BranchTreeSnapshot = { refs: [], stashes: [], worktrees: [] };
  /** What an unseen repo loads; saving keeps only the shared width here. */
  treeState: BranchTreeState = { shown: true, width: 260, pins: [] };
  treeStates = new Map<string, BranchTreeState>();
  treeWrites: { action: TreeWrite; name: string }[] = [];
  async branchTree(): Promise<BranchTreeSnapshot> {
    this.calls.push('branchTree');
    return this.tree;
  }
  /** Paths `removeWorktree` answers `hasChanges` for, unless forced. */
  worktreesWithChanges = new Set<string>();
  async addWorktree(worktree: NewWorktree): Promise<void> {
    this.calls.push(`addWorktree ${worktree.path} ${worktree.branch} ${worktree.create}`);
  }
  async removeWorktree(path: string, force: boolean): Promise<Removal> {
    this.calls.push(`removeWorktree ${path} ${force}`);
    return !force && this.worktreesWithChanges.has(path) ? 'hasChanges' : 'removed';
  }
  async worktreeHasChanges(path: string): Promise<boolean> {
    this.calls.push(`worktreeHasChanges ${path}`);
    return this.worktreesWithChanges.has(path);
  }
  async pruneWorktrees(): Promise<void> {
    this.calls.push('pruneWorktrees');
  }
  async unlockWorktree(path: string): Promise<void> {
    this.calls.push(`unlockWorktree ${path}`);
  }
  async treeWrite(action: TreeWrite, name: string): Promise<void> {
    this.treeWrites.push({ action, name });
    if (this.writeError) {
      const error = this.writeError;
      this.writeError = null;
      throw error;
    }
  }
  async loadBranchTreeState(root: string): Promise<BranchTreeState> {
    return this.treeStates.get(root) ?? this.treeState;
  }
  async saveBranchTreeState(root: string, value: BranchTreeState): Promise<void> {
    this.treeState = { ...this.treeState, width: value.width };
    this.treeStates.set(root, structuredClone(value));
  }
  /** The repos whose history shows all branches. */
  allBranches = new Set<string>();
  async loadAllBranches(root: string): Promise<boolean> {
    return this.allBranches.has(root);
  }
  async saveAllBranches(root: string, all: boolean): Promise<void> {
    if (all) this.allBranches.add(root);
    else this.allBranches.delete(root);
  }
  gitCheck: GitCheck = { ok: true, version: '2.49.0' };
  /** The folder the picker returns; `null` acts as a cancelled picker. */
  pickedFolder: string | null = null;
  /** Repos by the path they open from; any other path is not a repo. */
  repos = new Map<string, Repo>();
  /** The recent repos list; a successful `openRepo` puts the repo first, as the backend does. */
  recent: RecentRepo[] = [];
  /** What `headState` answers; a successful `switchBranch` moves it. */
  head: HeadState = { kind: 'branch', name: 'main' };
  /** When set, the next `switchBranch` fails with this message (once). */
  switchError: string | null = null;
  /** The open repo's whole history; `historyPage` slices it. */
  history: Commit[] = [];
  /** When set, `historyPage` fails with this message. */
  historyError: string | null = null;
  /** What `workingDirCounts` answers. */
  counts: WorkingDirCounts = { unstaged: 0, staged: 0 };
  /** What `repoUnchanged` answers; `null` makes it fail. */
  unchanged: boolean | null = false;
  /** `calls.length` at each `repoRefreshing`, kept out of `calls` (the views' reads). */
  refreshing: number[] = [];
  /** Commit details by SHA; any other SHA is not a commit. */
  details = new Map<string, CommitDetails>();
  /** What `workingDirChanges` answers. */
  changes: WorkingDirChanges = { unstaged: [], staged: [], conflicted: [] };
  /** When set, the next staging write fails with this message (once). */
  writeError: string | null = null;
  /** What `loadLayout` answers; `saveLayout` replaces it. */
  layout: Layout = {
    dividers: {},
    diffView: 'split',
    wrapLines: false,
  };
  /** The picks of every `stageHunks` / `unstageHunks` / `discardHunks` call, in order. */
  picks: HunkPick[][] = [];
  /** What `loadConfig` answers. */
  config: ConfigView = configView();
  /** When set, `setTheme` fails with this message. */
  saveError: string | null = null;
  /** What `placeActions` answers, by place. */
  placed: Partial<Record<Place, PlacedAction[]>> = {};
  shortcuts: PlacedAction[] = [];
  /** What `repoFileReview` answers. */
  review: TrustReviewView | null = null;
  /** When set, `trustRepoFile` and `ignoreRepoFile` fail with this message. */
  trustError: string | null = null;
  /** What `localBranches` answers. */
  branches: string[] = [];
  /** What `resolveCommand` answers; a thrown string acts as a greyed-out reason. */
  resolver: (id: string, values: InputValues) => string = (id, values) =>
    `${id} ${JSON.stringify(values)}`;
  /** Every `startRun` call's arguments, in order. */
  started: { place: LaunchPlace; id: string; selection: Selection; values: InputValues }[] = [];
  /** Every message `commit` got, in order. */
  commits: string[] = [];
  /** When set, the next `commit` fails with this message (once). */
  commitError: string | null = null;
  /** When set, `startRun` fails with this message. */
  startError: string | null = null;
  /** When set, `removeIndexLock` fails with this message. */
  removeLockError: string | null = null;
  /** The text `copyText` got last. */
  copied: string | null = null;
  /** What `operation` answers. */
  operationInProgress: Operation | null = null;
  /** Every `startOperationRun` message, in order. */
  operationMessages: string[] = [];
  /** When set, the next `markResolved` fails with this message (once). */
  markResolvedError: string | null = null;
  /** When set, `workingDirChanges` fails with this message. */
  changesError: string | null = null;
  /** What `launchPath` answers, once. */
  launch: string | null = null;
  private openPathListeners: ((path: string) => void)[] = [];
  private configListeners: ((view: ConfigView) => void)[] = [];
  private repoListeners: ((changed: RepoChanged) => void)[] = [];
  private outputListeners: ((output: RunOutput) => void)[] = [];
  private endedListeners: ((ended: RunEnded) => void)[] = [];
  calls: string[] = [];

  /** Acts as a second launch: forwards a path to the running app. */
  emitOpenPath(path: string): void {
    for (const listener of this.openPathListeners) listener(path);
  }

  /** Acts as the watcher: sends every listener a reloaded config. */
  emitConfig(view: ConfigView): void {
    this.config = view;
    for (const listener of this.configListeners) listener(view);
  }

  /** Acts as the repo watcher: sends a batch of changes. */
  emitRepoChanged(changed: RepoChanged): void {
    for (const listener of this.repoListeners) listener(changed);
  }

  /** Acts as the runner: sends a batch of output lines. */
  emitRunOutput(output: RunOutput): void {
    for (const listener of this.outputListeners) listener(output);
  }

  /** Acts as the runner: ends a run. */
  emitRunEnded(ended: RunEnded): void {
    for (const listener of this.endedListeners) listener(ended);
  }

  /** The toolbar's actions (`placed.toolbar`). */
  get toolbar(): PlacedAction[] {
    return this.placed.toolbar ?? [];
  }

  set toolbar(actions: PlacedAction[]) {
    this.placed.toolbar = actions;
  }

  async setAiActions(enabled: boolean): Promise<void> {
    this.calls.push(`setAiActions ${enabled}`);
    if (this.saveError) throw this.saveError;
  }

  async setTimeFormat(format: TimeFormat): Promise<void> {
    this.calls.push(`setTimeFormat ${format}`);
    if (this.saveError) throw this.saveError;
  }

  async setGraph(enabled: boolean): Promise<void> {
    this.calls.push(`setGraph ${enabled}`);
    if (this.saveError) throw this.saveError;
  }

  async setGroupWorktreeTabs(enabled: boolean): Promise<void> {
    this.calls.push(`setGroupWorktreeTabs ${enabled}`);
  }
  async setBranchTreePerRepo(enabled: boolean): Promise<void> {
    this.calls.push(`setBranchTreePerRepo ${enabled}`);
  }

  async setCollapseMerges(enabled: boolean): Promise<void> {
    this.calls.push(`setCollapseMerges ${enabled}`);
    if (this.saveError) throw this.saveError;
  }

  async setGraphWidth(width: GraphWidth): Promise<void> {
    this.calls.push(`setGraphWidth ${width}`);
    if (this.saveError) throw this.saveError;
  }

  async setGraphGlow(glow: GraphGlow): Promise<void> {
    this.calls.push(`setGraphGlow ${glow}`);
    if (this.saveError) throw this.saveError;
  }

  /** What `dateLocale` answers. */
  osDateLocale: DateLocale = { locale: 'en-GB', hour12: false };

  async dateLocale(): Promise<DateLocale> {
    return this.osDateLocale;
  }

  async actionDetail(id: string, selection: Selection): Promise<PlacedAction> {
    this.calls.push(`actionDetail ${id} ${describe(selection)}`);
    const action = this.config.actions.find((action) => action.id === id);
    if (!action) throw `No action "${id}"`;
    const unreviewed = this.config.unreviewed.includes(id);
    return { ...action, resolved: this.resolver(id, {}), greyed: null, unreviewed };
  }

  async openConfigFile(id: string | null): Promise<void> {
    this.calls.push(`openConfigFile ${id}`);
  }

  async openLicenses(): Promise<void> {
    this.calls.push('openLicenses');
  }

  /** What `loadSnippets` answers; `setSnippetEnabled` changes it and emits it. */
  snippets: SnippetsView = snippetsView();
  /** By name, the CSS a snippet applies once enabled. */
  snippetCss: Record<string, string> = {};
  /** When set, `setSnippetEnabled` fails with this message. */
  snippetError: string | null = null;
  private snippetListeners: ((view: SnippetsView) => void)[] = [];

  async loadSnippets(): Promise<SnippetsView> {
    this.calls.push('loadSnippets');
    return this.snippets;
  }

  async onSnippetsChanged(listener: (view: SnippetsView) => void): Promise<() => void> {
    this.snippetListeners.push(listener);
    return () => {
      this.snippetListeners = this.snippetListeners.filter((known) => known !== listener);
    };
  }

  /** Acts as the backend: sends every listener new snippets. */
  emitSnippets(view: SnippetsView): void {
    this.snippets = view;
    for (const listener of this.snippetListeners) listener(view);
  }

  async setSnippetEnabled(name: string, enabled: boolean): Promise<void> {
    this.calls.push(`setSnippetEnabled ${name} ${enabled}`);
    if (this.snippetError) throw this.snippetError;
    const snippets = this.snippets.snippets.map((snippet) =>
      snippet.name === name ? { ...snippet, enabled } : snippet,
    );
    this.emitSnippetList(snippets, this.snippets.manualOrder);
  }

  async setSnippetOrder(names: string[]): Promise<void> {
    this.calls.push(`setSnippetOrder ${names.join(',')}`);
    if (this.snippetError) throw this.snippetError;
    const byName = new Map(this.snippets.snippets.map((snippet) => [snippet.name, snippet]));
    const snippets = names.map((name) => byName.get(name)!);
    this.emitSnippetList(snippets, true);
  }

  async resetSnippetOrder(): Promise<void> {
    this.calls.push('resetSnippetOrder');
    if (this.snippetError) throw this.snippetError;
    const snippets = [...this.snippets.snippets].sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
    this.emitSnippetList(snippets, false);
  }

  /** Emits `snippets` in that order, applying the enabled ones that have CSS. */
  private emitSnippetList(snippets: SnippetEntry[], manualOrder: boolean): void {
    const applied = this.snippetsApplied({ ...this.snippets, snippets });
    this.emitSnippets({ ...this.snippets, snippets, applied, manualOrder });
  }

  async setSnippetsSuspended(suspended: boolean): Promise<void> {
    this.calls.push(`setSnippetsSuspended ${suspended}`);
    if (this.snippetError) throw this.snippetError;
    const applied = this.snippetsApplied({ ...this.snippets, suspended });
    this.emitSnippets({ ...this.snippets, suspended, applied });
  }

  /** What the backend applies for `view`: the enabled snippets in list order. */
  private snippetsApplied(view: SnippetsView): SnippetsView['applied'] {
    if (snippetStylingOff(view)) return [];
    return view.snippets
      .filter((snippet) => snippet.enabled && snippet.name in this.snippetCss)
      .map((snippet) => ({ name: snippet.name, css: this.snippetCss[snippet.name] }));
  }

  async openLogFolder(): Promise<void> {
    this.calls.push('openLogFolder');
  }

  async logFrontendError(message: string): Promise<void> {
    this.calls.push(`logFrontendError ${message}`);
  }

  /** What the update check finds; an `Error` makes it fail with its message. */
  update: AvailableUpdate | null | Error = null;
  async checkForUpdate(): Promise<AvailableUpdate | null> {
    this.calls.push('checkForUpdate');
    if (this.update instanceof Error) throw this.update.message;
    return this.update;
  }
  /** Set to make Install and restart fail with this message. */
  installError: string | null = null;
  async installUpdate(): Promise<void> {
    this.calls.push('installUpdate');
    if (this.installError) throw this.installError;
  }

  async openLink(url: string): Promise<void> {
    this.calls.push(`openLink ${url}`);
  }

  /** What `appVersion` answers. */
  version = '0.1.0';
  async appVersion(): Promise<string> {
    return this.version;
  }

  async openSnippetsFolder(): Promise<void> {
    this.calls.push('openSnippetsFolder');
  }

  async openDevtools(): Promise<void> {
    this.calls.push('openDevtools');
  }

  /** What `checkSnippets` answers. */
  snippetChecks: SnippetCheck[] = [];
  /** When set, `checkSnippets` fails with this message. */
  snippetCheckError: string | null = null;

  async checkSnippets(): Promise<SnippetCheck[]> {
    this.calls.push('checkSnippets');
    if (this.snippetCheckError) throw this.snippetCheckError;
    return this.snippetChecks;
  }

  /** What `commandLineState` answers; `setOnPath` and `setCitAlias` change it. */
  commandLine: CommandLineState = { folder: 'C:/Citadelle', onPath: false, alias: false };
  /** When set, `setOnPath` and `setCitAlias` fail with this message. */
  commandLineError: string | null = null;

  async commandLineState(): Promise<CommandLineState> {
    this.calls.push('commandLineState');
    return { ...this.commandLine };
  }

  async setOnPath(on: boolean): Promise<CommandLineState> {
    this.calls.push(`setOnPath ${on}`);
    if (this.commandLineError) throw this.commandLineError;
    this.commandLine = { ...this.commandLine, onPath: on };
    return { ...this.commandLine };
  }

  async setCitAlias(on: boolean): Promise<CommandLineState> {
    this.calls.push(`setCitAlias ${on}`);
    if (this.commandLineError) throw this.commandLineError;
    this.commandLine = { ...this.commandLine, alias: on };
    return { ...this.commandLine };
  }

  async placeActions(place: LaunchPlace, selection: Selection): Promise<PlacedAction[]> {
    this.calls.push(`placeActions ${place} ${describe(selection)}`);
    return place === null ? this.shortcuts : (this.placed[place] ?? []);
  }

  async resolveCommand(
    place: LaunchPlace,
    id: string,
    selection: Selection,
    values: InputValues,
    draft: TestDraft | null = null,
  ): Promise<string> {
    this.calls.push(`resolveCommand ${place} ${id}${draft ? ' draft' : ''}`);
    return this.resolver(id, values);
  }

  /** What `editorView` answers for the editor's fields. */
  answerEditorView: (fields: EditorFields, isNew: boolean) => EditorView = () => editorViewWith();
  /** Every save of the editor's fields, in order. */
  savedFields: EditorState[] = [];
  /** When set, the next editor write fails with this message (once). */
  editorError: string | null = null;
  /** What `actionHistory` answers, by action id. */
  histories: Record<string, ConfigChangeView[]> = {};

  async editorView({ fields, isNew }: EditorState, selection: Selection): Promise<EditorView> {
    this.calls.push(`editorView ${fields.id} ${isNew ? 'new' : 'edit'} ${describe(selection)}`);
    return this.answerEditorView(fields, isNew);
  }

  async saveEditorFields({ fields, isNew, toRepo }: EditorState): Promise<void> {
    this.editorWrite(`saveEditorFields ${fields.id}`);
    this.savedFields.push({ fields: structuredClone(fields), isNew, toRepo });
  }

  async disableAction(id: string): Promise<void> {
    this.editorWrite(`disableAction ${id}`);
  }

  async resetAction(id: string): Promise<void> {
    this.editorWrite(`resetAction ${id}`);
  }

  async actionHistory(id: string): Promise<ConfigChangeView[]> {
    this.calls.push(`actionHistory ${id}`);
    return this.histories[id] ?? [];
  }

  async undoChange(changeId: string): Promise<void> {
    this.editorWrite(`undoChange ${changeId}`);
  }

  private editorWrite(call: string): void {
    this.calls.push(call);
    const error = this.editorError;
    this.editorError = null;
    if (error) throw error;
  }

  /** The commit box's actions (`placed['commit-box']`). */
  get commitBox(): PlacedAction[] {
    return this.placed['commit-box'] ?? [];
  }

  set commitBox(actions: PlacedAction[]) {
    this.placed['commit-box'] = actions;
  }

  async commitBoxActions(): Promise<PlacedAction[]> {
    this.calls.push('commitBoxActions');
    return this.commitBox;
  }

  async commit(message: string): Promise<void> {
    this.calls.push('commit');
    this.commits.push(message);
    const error = this.commitError;
    this.commitError = null;
    if (error) throw error;
  }

  async startRun(
    runId: number,
    place: LaunchPlace,
    id: string,
    selection: Selection,
    values: InputValues,
    { draft }: StartRunOptions = {},
  ): Promise<RunStarted> {
    this.calls.push(`startRun ${runId} ${id}${draft ? ' draft' : ''}`);
    this.started.push({ place, id, selection, values });
    if (this.startError) throw this.startError;
    const action = Object.values(this.placed)
      .flat()
      .find((a) => a?.id === id);
    return { command: action?.resolved ?? '', repo: 'C:/code/app' };
  }

  async localBranches(): Promise<string[]> {
    this.calls.push('localBranches');
    return this.branches;
  }

  async cancelRun(root: string): Promise<void> {
    this.calls.push(`cancelRun ${root}`);
  }

  async operation(): Promise<Operation | null> {
    this.calls.push('operation');
    return this.operationInProgress;
  }

  async startOperationRun(
    runId: number,
    step: OperationStep,
    message: string,
  ): Promise<RunStarted> {
    this.calls.push(`startOperationRun ${runId} ${step}`);
    this.operationMessages.push(message);
    if (this.startError) throw this.startError;
    return { command: `git ${step}`, repo: 'C:/code/app' };
  }

  async markResolved(path: string): Promise<void> {
    this.calls.push(`markResolved ${path}`);
    const error = this.markResolvedError;
    this.markResolvedError = null;
    if (error) throw error;
  }

  async openFile(path: string): Promise<void> {
    this.calls.push(`openFile ${path}`);
  }

  async removeIndexLock(): Promise<void> {
    this.calls.push('removeIndexLock');
    if (this.removeLockError) throw this.removeLockError;
  }

  async onRunOutput(listener: (output: RunOutput) => void): Promise<() => void> {
    this.outputListeners.push(listener);
    return () => (this.outputListeners = this.outputListeners.filter((l) => l !== listener));
  }

  async onRunEnded(listener: (ended: RunEnded) => void): Promise<() => void> {
    this.endedListeners.push(listener);
    return () => (this.endedListeners = this.endedListeners.filter((l) => l !== listener));
  }

  async copyText(text: string): Promise<void> {
    this.calls.push('copyText');
    this.copied = text;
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

  async onRepoChanged(listener: (changed: RepoChanged) => void): Promise<() => void> {
    this.repoListeners.push(listener);
    return () => (this.repoListeners = this.repoListeners.filter((l) => l !== listener));
  }

  async repoFileReview(): Promise<TrustReviewView | null> {
    this.calls.push('repoFileReview');
    return this.review;
  }

  async trustRepoFile(hash: string): Promise<void> {
    this.calls.push(`trustRepoFile ${hash}`);
    if (this.trustError) throw this.trustError;
  }

  async ignoreRepoFile(hash: string): Promise<void> {
    this.calls.push(`ignoreRepoFile ${hash}`);
    if (this.trustError) throw this.trustError;
  }

  async setTheme(theme: Theme): Promise<void> {
    this.calls.push(`setTheme ${theme}`);
    if (this.saveError) throw this.saveError;
  }

  /** The OS light or dark choice; `emitOsTheme` acts as the OS switching it. */
  osTheme: ResolvedTheme = 'dark';
  private readonly osThemes = new Listeners<ResolvedTheme>();
  async watchOsTheme(listener: (theme: ResolvedTheme) => void): Promise<() => void> {
    listener(this.osTheme);
    return this.osThemes.on(listener);
  }
  emitOsTheme(theme: ResolvedTheme): void {
    this.osThemes.emit((this.osTheme = theme));
  }

  async checkGit(): Promise<GitCheck> {
    this.calls.push('checkGit');
    return this.gitCheck;
  }

  async openRepo(path: string): Promise<Repo> {
    this.calls.push(`openRepo ${path}`);
    const repo = this.repos.get(path);
    if (!repo) throw `Not a Git repo: ${path}`;
    this.recent = [
      { path: repo.root, missing: false },
      ...this.recent.filter((r) => r.path !== repo.root),
    ];
    return repo;
  }

  async watchRepo(path: string): Promise<Repo> {
    this.calls.push(`watchRepo ${path}`);
    const repo = this.repos.get(path);
    if (!repo) throw `Not a Git repo: ${path}`;
    return repo;
  }

  async unwatchRepo(root: string): Promise<void> {
    this.calls.push(`unwatchRepo ${root}`);
  }

  async closeRepo(): Promise<void> {
    this.calls.push('closeRepo');
  }

  /** What `loadTabs` answers; `saveTabs` replaces it. */
  tabs: SavedTabs = { tabs: [], groups: [], shown: 0 };

  async loadTabs(): Promise<SavedTabs> {
    return structuredClone(this.tabs);
  }

  async saveTabs(tabs: SavedTabs): Promise<void> {
    this.tabs = structuredClone(tabs);
  }

  async launchPath(): Promise<string | null> {
    this.calls.push('launchPath');
    const path = this.launch;
    this.launch = null;
    return path;
  }

  async onOpenPath(listener: (path: string) => void): Promise<() => void> {
    this.openPathListeners.push(listener);
    return () => (this.openPathListeners = this.openPathListeners.filter((l) => l !== listener));
  }

  async recentRepos(): Promise<RecentRepo[]> {
    this.calls.push('recentRepos');
    return this.recent;
  }

  async forgetRepo(path: string): Promise<void> {
    this.calls.push(`forgetRepo ${path}`);
    this.recent = this.recent.filter((r) => r.path !== path);
  }

  async headState(): Promise<HeadState> {
    this.calls.push('headState');
    return this.head;
  }

  async switchBranch(branch: string): Promise<void> {
    this.calls.push(`switchBranch ${branch}`);
    const error = this.switchError;
    this.switchError = null;
    if (error) throw error;
    this.head = { kind: 'branch', name: branch };
  }

  /** The order the last `historyPage` asked for. */
  historyOrder: HistoryOrder | null = null;

  /** What `mergeSides` answers, by the merge's SHA; no sides when absent. */
  sides = new Map<string, SideChain[]>();

  async mergeSides(merge: Commit): Promise<SideChain[]> {
    this.calls.push(`mergeSides ${merge.sha}`);
    return this.sides.get(merge.sha) ?? [];
  }

  /** What `hidingMerges` answers, by SHA; `[]` for a commit in `history`, `null` otherwise. */
  hiding = new Map<string, string[]>();

  async hidingMerges(scope: HistoryScope, sha: string): Promise<string[] | null> {
    this.calls.push(`hidingMerges ${scope.kind} ${sha}`);
    return this.hiding.get(sha) ?? (this.history.some((commit) => commit.sha === sha) ? [] : null);
  }

  async historyPage(
    scope: HistoryScope,
    order: HistoryOrder,
    skip: number,
    withoutFiles = false,
  ): Promise<Commit[]> {
    this.calls.push(`historyPage ${scope.kind} ${skip}`);
    this.historyOrder = order;
    if (this.historyError) throw this.historyError;
    const page = this.history.slice(skip, skip + HISTORY_PAGE_SIZE);
    return withoutFiles ? page.map((commit) => ({ ...commit, files: 0 })) : page;
  }

  /** When set, `fileCounts` fails with this message. */
  fileCountsError: string | null = null;

  async fileCounts(shas: string[]): Promise<FileCount[]> {
    this.calls.push(`fileCounts ${shas.length}`);
    if (this.fileCountsError) throw this.fileCountsError;
    const files = new Map(this.history.map((commit) => [commit.sha, commit.files]));
    return shas.map((sha) => ({ sha, files: files.get(sha) ?? 0 }));
  }

  async workingDirCounts(): Promise<WorkingDirCounts> {
    this.calls.push('workingDirCounts');
    return this.counts;
  }

  async repoRefreshing(): Promise<void> {
    this.refreshing.push(this.calls.length);
  }

  async repoUnchanged(): Promise<boolean> {
    this.calls.push('repoUnchanged');
    if (this.unchanged === null) throw 'Not a repo';
    return this.unchanged;
  }

  async commitDetails(sha: string): Promise<CommitDetails> {
    this.calls.push(`commitDetails ${sha}`);
    const details = this.details.get(sha);
    if (!details) throw `Not a commit: ${sha}`;
    return details;
  }

  async workingDirChanges(): Promise<WorkingDirChanges> {
    this.calls.push('workingDirChanges');
    if (this.changesError) throw this.changesError;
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

  async discardFiles(paths: string[]): Promise<void> {
    this.write(`discardFiles ${paths.join(',')}`);
  }

  async discardHunks(path: string, untracked: boolean, picks: HunkPick[]): Promise<void> {
    this.picks.push(picks);
    this.write(`discardHunks ${path}${untracked ? ' untracked' : ''}`);
  }

  async loadLayout(): Promise<Layout> {
    this.calls.push('loadLayout');
    return this.layout;
  }

  async saveLayout(layout: Layout): Promise<void> {
    this.calls.push('saveLayout');
    this.layout = layout;
  }

  private readonly layoutListeners = new Listeners<Layout>();
  onLayoutChanged = this.layoutListeners.on;
  /** Acts as the other window saving its layout. */
  emitLayout(layout: Layout): void {
    this.layout = layout;
    this.layoutListeners.emit(layout);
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

  async openSettingsWindow(): Promise<void> {
    this.calls.push('openSettingsWindow');
  }
  async showActionsList(): Promise<void> {
    this.calls.push('showActionsList');
  }
  private readonly showActionsListListeners = new Listeners<void>();
  onShowActionsList = this.showActionsListListeners.on;
  /** Acts as the Settings window's Open actions list reaching the main window. */
  emitShowActionsList = () => this.showActionsListListeners.emit();
  async showUpdateCheck(): Promise<void> {
    this.calls.push('showUpdateCheck');
  }
  private readonly updateCheckListeners = new Listeners<void>();
  onShowUpdateCheck = this.updateCheckListeners.on;
  /** Acts as the Settings window's Check for updates reaching the main window. */
  emitShowUpdateCheck = () => this.updateCheckListeners.emit();
  private readonly settingsShownListeners = new Listeners<void>();
  onSettingsShown = this.settingsShownListeners.on;
  /** Acts as the backend showing the Settings window again. */
  emitSettingsShown = () => this.settingsShownListeners.emit();
}

/** A backend event's listeners: `on` subscribes, resolving to an unsubscribe. */
class Listeners<T> {
  private all: ((value: T) => void)[] = [];
  readonly on = async (listener: (value: T) => void): Promise<() => void> => {
    this.all.push(listener);
    return () => (this.all = this.all.filter((known) => known !== listener));
  };
  emit(value: T): void {
    for (const listener of this.all) listener(value);
  }
}

/** A selection as the call log writes it: `nothing`, `a,b`, `files x,y@sha`, `branch main`. */
function describe(selection: Selection): string {
  switch (selection.kind) {
    case 'nothing':
      return 'nothing';
    case 'commits':
      return selection.shas.join(',');
    case 'files':
      return `files ${selection.files.join(',')}${selection.sha ? `@${selection.sha}` : ''}`;
    case 'branch':
      return `branch ${selection.branch}`;
  }
}

/** Provides a `MockCommands` in place of the Tauri one. */
export function provideMockCommands(mock = new MockCommands()) {
  return [{ provide: Commands, useValue: mock }];
}
