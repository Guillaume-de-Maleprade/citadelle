import { getVersion } from '@tauri-apps/api/app';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';

import type {
  EditorState,
  EditorView,
  ConfigChangeView,
  Commands,
  CommandLineState,
  BranchTreeSnapshot,
  BranchTreeState,
  TreeWrite,
  Commit,
  FileCount,
  DateLocale,
  TimeFormat,
  GraphGlow,
  GraphWidth,
  HistoryOrder,
  SideChain,
  CommitDetails,
  ConfigView,
  GitCheck,
  HeadState,
  HistoryScope,
  HunkPick,
  InputValues,
  Layout,
  LaunchPlace,
  Operation,
  OperationStep,
  PlacedAction,
  RecentRepo,
  Repo,
  SavedTabs,
  RepoChanged,
  RunEnded,
  RunOutput,
  RunStarted,
  SnippetCheck,
  AvailableUpdate,
  SnippetsView,
  StartRunOptions,
  TestDraft,
  Selection,
  ResolvedTheme,
  Theme,
  TrustReviewView,
  WorkingDirChanges,
  WorkingDirCounts,
  NewWorktree,
  Removal,
} from './commands';

/** `Commands` over Tauri's `invoke`; command names match `crates/citadelle-app/src/lib.rs`. */
export class TauriCommands implements Commands {
  branchTree(): Promise<BranchTreeSnapshot> {
    return invoke('branch_tree');
  }
  treeWrite(action: TreeWrite, name: string): Promise<void> {
    return invoke('tree_write', { action, name });
  }
  addWorktree(worktree: NewWorktree): Promise<void> {
    return invoke('add_worktree', { worktree });
  }
  removeWorktree(path: string, force: boolean): Promise<Removal> {
    return invoke('remove_worktree', { path, force });
  }
  worktreeHasChanges(path: string): Promise<boolean> {
    return invoke('worktree_has_changes', { path });
  }
  pruneWorktrees(): Promise<void> {
    return invoke('prune_worktrees');
  }
  unlockWorktree(path: string): Promise<void> {
    return invoke('unlock_worktree', { path });
  }
  loadBranchTreeState(root: string): Promise<BranchTreeState> {
    return invoke('load_branch_tree_state', { root });
  }
  saveBranchTreeState(root: string, value: BranchTreeState): Promise<void> {
    return invoke('save_branch_tree_state', { root, value });
  }
  loadAllBranches(root: string): Promise<boolean> {
    return invoke('load_all_branches', { root });
  }
  saveAllBranches(root: string, all: boolean): Promise<void> {
    return invoke('save_all_branches', { root, all });
  }
  async checkGit(): Promise<GitCheck> {
    try {
      return { ok: true, version: await invoke<string>('check_git') };
    } catch (message) {
      return { ok: false, message: String(message) };
    }
  }

  openRepo(path: string): Promise<Repo> {
    return invoke<Repo>('open_repo', { path });
  }

  watchRepo(path: string): Promise<Repo> {
    return invoke<Repo>('watch_repo', { path });
  }

  unwatchRepo(root: string): Promise<void> {
    return invoke<void>('unwatch_repo', { root });
  }

  closeRepo(): Promise<void> {
    return invoke<void>('close_repo');
  }

  loadTabs(): Promise<SavedTabs> {
    return invoke<SavedTabs>('load_tabs');
  }

  saveTabs(tabs: SavedTabs): Promise<void> {
    return invoke<void>('save_tabs', { tabs });
  }

  launchPath(): Promise<string | null> {
    return invoke<string | null>('launch_path');
  }

  onOpenPath(listener: (path: string) => void): Promise<() => void> {
    return listen<string>('open-path', (event) => listener(event.payload));
  }

  recentRepos(): Promise<RecentRepo[]> {
    return invoke<RecentRepo[]>('recent_repos');
  }

  forgetRepo(path: string): Promise<void> {
    return invoke<void>('forget_repo', { path });
  }

  headState(): Promise<HeadState> {
    return invoke<HeadState>('head_state');
  }

  switchBranch(branch: string): Promise<void> {
    return invoke<void>('switch_branch', { branch });
  }

  historyPage(
    scope: HistoryScope,
    order: HistoryOrder,
    skip: number,
    withoutFiles = false,
  ): Promise<Commit[]> {
    return invoke<Commit[]>('history_page', { scope, order, skip, withoutFiles });
  }

  fileCounts(shas: string[]): Promise<FileCount[]> {
    return invoke<FileCount[]>('file_counts', { shas });
  }

  mergeSides(merge: Commit): Promise<SideChain[]> {
    return invoke<SideChain[]>('merge_sides', { parents: merge.parents });
  }

  hidingMerges(scope: HistoryScope, sha: string): Promise<string[] | null> {
    return invoke<string[] | null>('hiding_merges', { scope, sha });
  }

  workingDirCounts(): Promise<WorkingDirCounts> {
    return invoke<WorkingDirCounts>('working_dir_counts');
  }

  repoRefreshing(): Promise<void> {
    return invoke<void>('repo_refreshing');
  }

  repoUnchanged(): Promise<boolean> {
    return invoke<boolean>('repo_unchanged');
  }

  commitDetails(sha: string): Promise<CommitDetails> {
    return invoke<CommitDetails>('commit_details', { sha });
  }

  workingDirChanges(): Promise<WorkingDirChanges> {
    return invoke<WorkingDirChanges>('working_dir_changes');
  }

  stageFiles(paths: string[]): Promise<void> {
    return invoke<void>('stage_files', { paths });
  }

  unstageFiles(paths: string[]): Promise<void> {
    return invoke<void>('unstage_files', { paths });
  }

  stageAll(): Promise<void> {
    return invoke<void>('stage_all');
  }

  unstageAll(): Promise<void> {
    return invoke<void>('unstage_all');
  }

  stageHunks(path: string, untracked: boolean, picks: HunkPick[]): Promise<void> {
    return invoke<void>('stage_hunks', { path, untracked, picks });
  }

  unstageHunks(path: string, oldPath: string | null, picks: HunkPick[]): Promise<void> {
    return invoke<void>('unstage_hunks', { path, oldPath, picks });
  }

  discardFiles(paths: string[]): Promise<void> {
    return invoke<void>('discard_files', { paths });
  }

  discardHunks(path: string, untracked: boolean, picks: HunkPick[]): Promise<void> {
    return invoke<void>('discard_hunks', { path, untracked, picks });
  }

  loadLayout(): Promise<Layout> {
    return invoke<Layout>('load_layout');
  }

  saveLayout(layout: Layout): Promise<void> {
    return invoke<void>('save_layout', { layout });
  }

  /** Twin of `LAYOUT_CHANGED_EVENT` in `crates/citadelle-app/src/window.rs`. */
  onLayoutChanged(listener: (layout: Layout) => void): Promise<() => void> {
    return listen<Layout>('layout-changed', (event) => listener(event.payload));
  }

  loadConfig(): Promise<ConfigView> {
    return invoke<ConfigView>('load_config');
  }

  onConfigChanged(listener: (view: ConfigView) => void): Promise<() => void> {
    return listen<ConfigView>('config-changed', (event) => listener(event.payload));
  }

  onRepoChanged(listener: (changed: RepoChanged) => void): Promise<() => void> {
    return listen<RepoChanged>('repo-changed', (event) => listener(event.payload));
  }

  setTheme(theme: Theme): Promise<void> {
    return invoke<void>('set_theme', { theme });
  }

  /**
   * Tauri's window theme, cross-platform (ADR 0006); outside Tauri, or where the
   * window cannot tell, `prefers-color-scheme`.
   */
  async watchOsTheme(listener: (theme: ResolvedTheme) => void): Promise<() => void> {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const fromMedia = (): ResolvedTheme => (media.matches ? 'dark' : 'light');
    if (!isTauri()) {
      const onChange = (): void => listener(fromMedia());
      listener(fromMedia());
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    const appWindow = getCurrentWindow();
    listener((await appWindow.theme()) ?? fromMedia());
    return appWindow.onThemeChanged(({ payload }) => listener(payload));
  }

  setAiActions(enabled: boolean): Promise<void> {
    return invoke<void>('set_ai_actions', { enabled });
  }

  setTimeFormat(format: TimeFormat): Promise<void> {
    return invoke<void>('set_time_format', { format });
  }

  setGraph(enabled: boolean): Promise<void> {
    return invoke<void>('set_graph', { enabled });
  }

  setCollapseMerges(enabled: boolean): Promise<void> {
    return invoke<void>('set_collapse_merges', { enabled });
  }

  setBranchTreePerRepo(enabled: boolean): Promise<void> {
    return invoke<void>('set_branch_tree_per_repo', { enabled });
  }
  setGroupWorktreeTabs(enabled: boolean): Promise<void> {
    return invoke<void>('set_group_worktree_tabs', { enabled });
  }

  setGraphWidth(width: GraphWidth): Promise<void> {
    return invoke<void>('set_graph_width', { width });
  }

  setGraphGlow(glow: GraphGlow): Promise<void> {
    return invoke<void>('set_graph_glow', { glow });
  }

  dateLocale(): Promise<DateLocale> {
    return invoke<DateLocale>('date_locale');
  }

  actionDetail(id: string, selection: Selection): Promise<PlacedAction> {
    return invoke('action_detail', { id, selection });
  }

  openConfigFile(id: string | null): Promise<void> {
    return invoke('open_config_file', { id });
  }

  openLicenses(): Promise<void> {
    return invoke('open_licenses');
  }

  loadSnippets(): Promise<SnippetsView> {
    return invoke<SnippetsView>('load_snippets');
  }

  onSnippetsChanged(listener: (view: SnippetsView) => void): Promise<() => void> {
    return listen<SnippetsView>('snippets-changed', (event) => listener(event.payload));
  }

  setSnippetEnabled(name: string, enabled: boolean): Promise<void> {
    return invoke<void>('set_snippet_enabled', { name, enabled });
  }

  setSnippetOrder(names: string[]): Promise<void> {
    return invoke<void>('set_snippet_order', { names });
  }

  resetSnippetOrder(): Promise<void> {
    return invoke<void>('reset_snippet_order');
  }

  setSnippetsSuspended(suspended: boolean): Promise<void> {
    return invoke<void>('set_snippets_suspended', { suspended });
  }

  openSnippetsFolder(): Promise<void> {
    return invoke<void>('open_snippets_folder');
  }

  openLogFolder(): Promise<void> {
    return invoke<void>('open_log_folder');
  }

  logFrontendError(message: string): Promise<void> {
    return invoke<void>('log_frontend_error', { message });
  }

  checkForUpdate(): Promise<AvailableUpdate | null> {
    return invoke<AvailableUpdate | null>('check_for_update');
  }

  installUpdate(): Promise<void> {
    return invoke<void>('install_update');
  }

  openLink(url: string): Promise<void> {
    return invoke<void>('open_link', { url });
  }

  appVersion(): Promise<string> {
    return getVersion();
  }

  openDevtools(): Promise<void> {
    return invoke<void>('open_devtools');
  }

  checkSnippets(): Promise<SnippetCheck[]> {
    return invoke<SnippetCheck[]>('check_snippets');
  }

  commandLineState(): Promise<CommandLineState> {
    return invoke<CommandLineState>('command_line_state');
  }

  setOnPath(on: boolean): Promise<CommandLineState> {
    return invoke<CommandLineState>('set_on_path', { on });
  }

  setCitAlias(on: boolean): Promise<CommandLineState> {
    return invoke<CommandLineState>('set_cit_alias', { on });
  }

  repoFileReview(): Promise<TrustReviewView | null> {
    return invoke<TrustReviewView | null>('repo_file_review');
  }

  trustRepoFile(hash: string): Promise<void> {
    return invoke<void>('trust_repo_file', { hash });
  }

  ignoreRepoFile(hash: string): Promise<void> {
    return invoke<void>('ignore_repo_file', { hash });
  }

  placeActions(place: LaunchPlace, selection: Selection): Promise<PlacedAction[]> {
    return invoke<PlacedAction[]>('place_actions', { place, selection });
  }

  commitBoxActions(): Promise<PlacedAction[]> {
    return invoke<PlacedAction[]>('commit_box_actions');
  }

  commit(message: string): Promise<void> {
    return invoke<void>('commit', { message });
  }

  resolveCommand(
    place: LaunchPlace,
    id: string,
    selection: Selection,
    values: InputValues,
    draft: TestDraft | null = null,
  ): Promise<string> {
    return invoke<string>('resolve_command', {
      place,
      id,
      selection,
      values,
      draft: draft?.fields ?? null,
      toRepo: draft?.toRepo ?? null,
    });
  }

  startRun(
    runId: number,
    place: LaunchPlace,
    id: string,
    selection: Selection,
    values: InputValues,
    options: StartRunOptions = {},
  ): Promise<RunStarted> {
    const { draft = null, expectedCommand, confirmed = false, expectedFingerprint } = options;
    return invoke<RunStarted>('start_run', {
      runId,
      place,
      id,
      selection,
      values,
      draft: draft?.fields ?? null,
      toRepo: draft?.toRepo ?? null,
      expectedCommand,
      confirmed,
      expectedFingerprint,
    });
  }

  editorView({ fields, isNew, toRepo }: EditorState, selection: Selection): Promise<EditorView> {
    return invoke<EditorView>('editor_view', { fields, isNew, toRepo, selection });
  }

  saveEditorFields(
    { fields, isNew, toRepo }: EditorState,
    unreviewedChanges: string[],
  ): Promise<void> {
    return invoke<void>('save_editor_fields', { fields, isNew, toRepo, unreviewedChanges });
  }

  disableAction(id: string): Promise<void> {
    return invoke<void>('disable_action', { id });
  }

  resetAction(id: string): Promise<void> {
    return invoke<void>('reset_action', { id });
  }

  actionHistory(id: string): Promise<ConfigChangeView[]> {
    return invoke<ConfigChangeView[]>('action_history', { id });
  }

  undoChange(changeId: string): Promise<void> {
    return invoke<void>('undo_change', { changeId });
  }

  localBranches(): Promise<string[]> {
    return invoke<string[]>('local_branches');
  }

  cancelRun(root: string): Promise<void> {
    return invoke<void>('cancel_run', { root });
  }

  operation(): Promise<Operation | null> {
    return invoke<Operation | null>('operation');
  }

  startOperationRun(runId: number, step: OperationStep, message: string): Promise<RunStarted> {
    return invoke<RunStarted>('start_operation_run', { runId, step, message });
  }

  markResolved(path: string): Promise<void> {
    return invoke<void>('mark_resolved', { path });
  }

  openFile(path: string): Promise<void> {
    return invoke<void>('open_file', { path });
  }

  removeIndexLock(): Promise<void> {
    return invoke<void>('remove_index_lock');
  }

  onRunOutput(listener: (output: RunOutput) => void): Promise<() => void> {
    return listen<RunOutput>('run-output', (event) => listener(event.payload));
  }

  onRunEnded(listener: (ended: RunEnded) => void): Promise<() => void> {
    return listen<RunEnded>('run-ended', (event) => listener(event.payload));
  }

  copyText(text: string): Promise<void> {
    return navigator.clipboard.writeText(text);
  }

  async pickFolder(): Promise<string | null> {
    const picked = await open({ directory: true, multiple: false, title: 'Open a repo' });
    return typeof picked === 'string' ? picked : null;
  }

  minimizeWindow(): Promise<void> {
    return getCurrentWindow().minimize();
  }

  toggleMaximizeWindow(): Promise<void> {
    return getCurrentWindow().toggleMaximize();
  }

  closeWindow(): Promise<void> {
    return getCurrentWindow().close();
  }

  openSettingsWindow(): Promise<void> {
    return invoke<void>('open_settings_window');
  }

  showActionsList(): Promise<void> {
    return invoke<void>('show_actions_list');
  }

  /** Twin of `SHOW_ACTIONS_LIST_EVENT` in `crates/citadelle-app/src/window.rs`. */
  onShowActionsList(listener: () => void): Promise<() => void> {
    return listen('show-actions-list', () => listener());
  }

  showUpdateCheck(): Promise<void> {
    return invoke<void>('show_update_check');
  }

  /** Twin of `SHOW_UPDATE_CHECK_EVENT` in `crates/citadelle-app/src/window.rs`. */
  onShowUpdateCheck(listener: () => void): Promise<() => void> {
    return listen('show-update-check', () => listener());
  }

  /** Twin of `SETTINGS_SHOWN_EVENT` in `crates/citadelle-app/src/window.rs`. */
  onSettingsShown(listener: () => void): Promise<() => void> {
    return listen('settings-shown', () => listener());
  }
}
