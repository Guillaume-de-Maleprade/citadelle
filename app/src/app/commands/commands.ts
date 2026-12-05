import { Service } from '@angular/core';

import type { RepoChanges } from '../refresh/repo-changes';
import type { GroupColor } from '../tabs/tab-row';
import type { GraphGlow, GraphWidth, Settings, Theme, TimeFormat } from './settings-types';
import type { ResolvedTheme } from './settings-types';
import type { SnippetsView, SnippetCheck } from './snippet-types';
import type { AvailableUpdate } from './update-types';
import { TauriCommands } from './tauri-commands';

export type { RepoChanges };
export * from './snippet-types';
export * from './update-types';
export * from './settings-types';

/** An open repo, as `git rev-parse` locates it (Rust: `citadelle_git::Repo`). */
export interface Repo {
  /** The working tree root, with forward slashes. */
  root: string;
  gitDir: string;
  commonDir: string;
}

/** A repo on the recent repos list (spec §11; Rust: `citadelle_core::RecentRepo`). */
export interface RecentRepo {
  /** The working tree root, with forward slashes. */
  path: string;
  /** The folder no longer exists: greyed with "Missing" and a Remove entry. */
  missing: boolean;
}

/** The tabs as app state saves them (`docs/spec/tabs.md`; Rust: `citadelle_core::SavedTabs`). */
export interface SavedTabs {
  /** In row order; `path` is `null` for an empty tab. */
  tabs: { path: string | null; group: number | null }[];
  groups: { id: number; name: string; color: GroupColor; collapsed: boolean }[];
  /** The index in `tabs` of the shown tab. */
  shown: number;
}

/** Where HEAD points (spec §18.1; Rust: `citadelle_git::HeadState`). */
export type HeadState = { kind: 'branch'; name: string } | { kind: 'detached'; sha: string };

/** A ref shown as a chip on a history row (Rust: `citadelle_git::RefChip`). */
export type RefChip =
  | { kind: 'local'; name: string; head: boolean }
  | { kind: 'remote'; name: string }
  | { kind: 'tag'; name: string };

/** One history row (Rust: `citadelle_git::Commit`). */
export interface Commit {
  sha: string;
  subject: string;
  authorName: string;
  /** Author date, seconds since the Unix epoch. */
  authorTime: number;
  /** Parent SHAs, first parent first; none for a root commit. */
  parents: string[];
  /** Current branch, other local branches, remote branches, tags; never HEAD itself. */
  refs: RefChip[];
  /** HEAD points to this commit, through a branch or detached. */
  head: boolean;
  /** Files changed, against the first parent for a merge. */
  files: number;
}

/** How many files one commit changed (Rust: `citadelle_git::FileCount`). */
export interface FileCount {
  sha: string;
  files: number;
}

/** Who authored or committed, and when (Rust: `citadelle_git::Signature`). */
export interface Signature {
  name: string;
  email: string;
  /** Seconds since the Unix epoch. */
  time: number;
}

/** A file card's status letter, as git's `--raw` prints it (Rust: `citadelle_git::FileStatus`). */
export type FileStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T';

/** One line of a hunk (Rust: `citadelle_git::DiffLine`). */
export interface DiffLine {
  kind: 'context' | 'added' | 'removed';
  oldLine: number | null;
  newLine: number | null;
  /** The line without its prefix and line ending. */
  text: string;
}

/** One hunk of a unified diff (Rust: `citadelle_git::Hunk`). */
export interface Hunk {
  /** The `@@ -a,b +c,d @@ …` line. */
  header: string;
  lines: DiffLine[];
}

/** A binary file's sizes in bytes; `null` on the side where it doesn't exist. */
export interface BinarySizes {
  oldSize: number | null;
  newSize: number | null;
}

/** One changed file of a commit (Rust: `citadelle_git::FileDiff`). */
export interface FileDiff {
  status: FileStatus;
  path: string;
  /** The path before a rename or copy. */
  oldPath: string | null;
  added: number;
  removed: number;
  /** Set for a binary file, which shows its header only. */
  binary: BinarySizes | null;
  hunks: Hunk[];
}

/** One commit as the commit details pane shows it (Rust: `citadelle_git::CommitDetails`). */
export interface CommitDetails {
  sha: string;
  /** First parent first. */
  parents: string[];
  subject: string;
  /** The full message, subject included. */
  message: string;
  author: Signature;
  committer: Signature;
  refs: RefChip[];
  /** Changed files against the first parent. */
  files: FileDiff[];
}

/** Files per zone, for the working-directory row (Rust: `citadelle_git::WorkingDirCounts`). */
export interface WorkingDirCounts {
  unstaged: number;
  staged: number;
}

/** One of the two halves of the changes pane (Rust: `citadelle_git::Zone`). */
export type Zone = 'unstaged' | 'staged';

/** One file in a zone: its diff there (Rust: `citadelle_git::ZoneFile`). */
export interface ZoneFile extends FileDiff {
  /** An untracked file, shown in Unstaged as an all-added diff. */
  untracked: boolean;
}

/**
 * A file with an unresolved conflict (Rust: `citadelle_git::ConflictedFile`):
 * its working copy against HEAD, markers and all.
 */
export interface ConflictedFile extends FileDiff {
  /** The conflicts left; at least 1 while any marker remains, 0 once all are gone. */
  conflicts: number;
}

/**
 * Both zones, each sorted by path, and the Conflicted group at the top of
 * Unstaged (Rust: `citadelle_git::WorkingDirChanges`).
 */
export interface WorkingDirChanges {
  unstaged: ZoneFile[];
  staged: ZoneFile[];
  conflicted: ConflictedFile[];
}

/** The five operations the window shows (spec §24.1; Rust: `OperationKind`). */
export type OperationKind = 'merge' | 'rebase' | 'cherryPick' | 'revert' | 'am';

/** The operation in progress (Rust: `citadelle_git::Operation`). */
export interface Operation {
  kind: OperationKind;
  /** The branch being merged in (merge) or rebased (rebase). */
  branch: string | null;
  /** The branch merged into (merge) or rebased onto (rebase). */
  onto: string | null;
  /** The commit picked or reverted, 7 characters. */
  commit: string | null;
  step: { current: number; total: number } | null;
  /** Skip is offered: a rebase, or a cherry-pick or revert sequence. */
  canSkip: boolean;
  /** `MERGE_MSG` without its `#` lines; `null` without one, and for `git am`. */
  message: string | null;
  /** The commit a rebase stopped at. */
  stoppedAt: { sha: string; subject: string } | null;
}

/** A banner button (spec §24.3; Rust: `OperationStep`). */
export type OperationStep = 'continue' | 'abort' | 'skip';

/**
 * A hunk to stage or unstage, as the zone drew it, with the lines picked in
 * it (Rust: `citadelle_git::HunkPick`). The backend refuses a hunk that no
 * longer reads the same.
 */
export interface HunkPick {
  /** The hunk's index in its file. */
  index: number;
  hunk: Hunk;
  /** Indexes into the hunk's lines; `null` takes the whole hunk. */
  lines: number[] | null;
}

/** How the diffs show a file's changes (see `GLOSSARY.md`; Rust: `citadelle_core::DiffView`). */
export type DiffView = 'unified' | 'split';

/** The command line on PATH (spec §28.3): the folder holding `citadelle.exe`. */
export interface CommandLineState {
  folder: string;
  /** Whether the folder is on the user PATH. */
  onPath: boolean;
  /** Whether `cit.cmd` is next to `citadelle.exe`. */
  alias: boolean;
}

/** The window layout kept in app state (spec §12; Rust: `citadelle_core::Layout`). */
export interface Layout {
  /** Divider positions by name, each the share before the divider (0 to 1). */
  dividers: Record<string, number>;
  diffView: DiffView;
  /** Long diff lines wrap instead of scrolling sideways. */
  wrapLines: boolean;
}

/**
 * Which commits the history list shows (spec §14; Rust: `citadelle_git::HistoryScope`).
 * One value the history view is built from; new scopes are new variants.
 */
export type HistoryScope = { kind: 'head' } | { kind: 'branch'; name: string } | { kind: 'all' };

/**
 * The order of a history page (Rust: `citadelle_git::HistoryOrder`): git's
 * default for the flat list, `--topo-order` for the graph, and with
 * `--first-parent` too for the graph with merges collapsed.
 */
export type HistoryOrder = 'default' | 'topo' | 'firstParent';

/**
 * One side of a merge, read when it expands (spec §14; Rust:
 * `citadelle_git::SideChain`): the first-parent chain of a later parent,
 * newest first, down to where it meets the merge's first-parent chain.
 */
export interface SideChain {
  commits: Commit[];
  /** The first commit of the merge's first-parent chain the side descends from; `null` when none. */
  meets: string | null;
}

export interface TreeRef {
  kind: 'local' | 'remote' | 'tag';
  name: string;
  fullName: string;
  sha: string;
  current: boolean;
  ahead: number;
  behind: number;
}
export interface Stash {
  name: string;
  sha: string;
  subject: string;
}
export interface BranchTreeSnapshot {
  refs: TreeRef[];
  stashes: Stash[];
  /** The Worktrees section, the main one first (#173). */
  worktrees: Worktree[];
}
/** One entry of `git worktree list` (Rust: `citadelle_git::Worktree`). */
export interface Worktree {
  /** The working tree root, with forward slashes. */
  path: string;
  /** The local branch checked out there; `null` when detached. */
  branch: string | null;
  sha: string;
  /** The main working tree, the one the repo was made in. */
  main: boolean;
  /** The working tree the shown tab is open in. */
  current: boolean;
  locked: boolean;
  /** Its folder is gone: only Prune clears it. */
  missing: boolean;
}
/** What a new worktree checks out (Rust: `citadelle_git::NewWorktree`). */
export interface NewWorktree {
  path: string;
  branch: string;
  /** Creates `branch` at the current commit instead of checking out an existing one. */
  create: boolean;
}
/** How a remove went (Rust: `citadelle_git::Removal`). */
export type Removal = 'removed' | 'hasChanges';
export interface BranchTreeState {
  shown: boolean;
  width: number;
  pins: string[];
}
export type TreeWrite =
  'checkoutRemote' | 'checkoutTag' | 'deleteTag' | 'applyStash' | 'popStash' | 'dropStash';

/** The default history scope: `git log HEAD`. */
export const HEAD_SCOPE: HistoryScope = { kind: 'head' };

/** Commits per history page (spec §3); matches `HISTORY_PAGE_SIZE` in the app crate. */
export const HISTORY_PAGE_SIZE = 500;

/** The OS regional format; null falls back to the WebView's (Rust: `DateLocale`). */
export interface DateLocale {
  locale: string | null;
  hour12: boolean | null;
}

/** Where an action shows (spec §6.2; Rust: `citadelle_core::Place`). */
/** null launches an action by its shortcut, independently of places. */
export type LaunchPlace = Place | null;

export type Place = 'toolbar' | 'palette' | 'commit' | 'working' | 'file' | 'branch' | 'commit-box';

/** One value asked for before a run (spec §6.4; Rust: `citadelle_core::Input`). */
export type Input = { name: string; title: string | null } & (
  | { type: 'text'; default: string | null }
  | { type: 'choice'; options: string[]; default: string | null }
  | { type: 'checkbox'; value: string; default: boolean }
  | { type: 'branch'; default: string | null }
);

/** `confirm = true` or a message (Rust: `citadelle_core::Confirm`). */
export type Confirm = { kind: 'yes' } | { kind: 'message'; message: string };

/** What the input dialog gives, by input name: a checkbox is ticked or not (Rust: `InputValues`). */
export type InputValues = Record<string, string | boolean>;

/** How an action's button arranges its icon and label (Rust: `ActionLayout`). */
export type ActionLayout = 'icon-left' | 'icon-right' | 'icon-only';

/** An effective action (Rust: `citadelle_core::Action`); later slices use more of it. */
export interface Action {
  id: string;
  layer: 'builtIn' | 'user' | 'repo';
  overriddenBy: Action['layer'][];
  fieldSources: Record<string, Action['layer']>;
  entryLine: number | null;
  label: string;
  description: string | null;
  command: string;
  places: Place[];
  multi: boolean;
  inputs: Input[];
  confirm: Confirm | null;
  icon: string | null;
  /** How its button arranges icon and label (spec §20). */
  layout: ActionLayout;
  shortcut: string | null;
  shortcutWarning?: string | null;
  enabled: boolean;
  /** `"message"`: stdout replaces the commit box text (spec §17.3). */
  output: 'log' | 'message';
  timeout: number | null;
  ai: boolean;
  /** A detached action: its run ends once the command started, which keeps going (spec §6.1). */
  detach: boolean;
  /** It comes from an untrusted or ignored repo file: greyed, with a `repo` tag (spec §8). */
  untrusted: boolean;
}

/** What fills an action's variables (Rust: `citadelle_core::Selection`). */
export type Selection =
  | { kind: 'nothing' }
  /** Oldest first, the order `${shas}` expands in. */
  | { kind: 'commits'; shas: string[] }
  /** In list order; `sha` is the commit they show in, `null` in the working directory. */
  | { kind: 'files'; files: string[]; sha: string | null }
  /** The branch right-clicked, not the current one. */
  | { kind: 'branch'; branch: string };

/** An action as a place shows it for the current selection (Rust: `PlacedAction`). */
export interface PlacedAction extends Action {
  /** A hash of the action and its unreviewed config changes; a run is refused when it changed since. */
  fingerprint?: string;
  /** The resolved command, when it can run for the selection. */
  resolved: string | null;
  /** Why it can't (spec §6.5), apart from another run going. */
  greyed: string | null;
  /** Its latest config change came from an agent: the first click asks first (spec §32.2). */
  unreviewed: boolean;
}

/** What the backend ran (Rust: `RunStarted`). */
export interface RunStarted {
  command: string;
  /** The repo folder. */
  repo: string;
}

export interface OutputLine {
  stream: 'stdout' | 'stderr';
  text: string;
}

/** A batch of a run's output (Rust: `RunOutput`). */
export interface RunOutput {
  runId: number;
  lines: OutputLine[];
}

/** How a run ended (Rust: `citadelle_git::run::RunOutcome`). */
export type RunOutcome =
  | { kind: 'exited'; code: number }
  | { kind: 'timedOut'; seconds: number }
  | { kind: 'cancelled' }
  /** A detached action's run: its command started and was left going. */
  | { kind: 'started' };

/** A sign-in hint (spec §9.5; Rust: `SignInHint`). */
export interface SignInHint {
  kind: 'ssh' | 'https';
  text: string;
}

/** A run's end (Rust: `RunEnded`). */
export interface RunEnded {
  runId: number;
  outcome: RunOutcome;
  durationMs: number;
  /** The last 3 lines of stderr. */
  stderrTail: string[];
  hint: SignInHint | null;
  /** After a cancel, `index.lock` was left behind: offer Remove lock. */
  indexLockLeft: boolean;
  /** An `output = "message"` action's stdout, untrimmed; `null` for the others. */
  message: string | null;
}

/** A config file that fails to load, with the shared error text (spec §5.5). */
export interface ConfigFileError {
  file: string;
  message: string;
}

/** The config as the backend has it after every load (Rust: `ConfigView`). */
export interface ConfigView {
  /** By action id, the config changes that make it unreviewed: what saving it in the editor reviews. */
  unreviewedChanges?: Record<string, string[]>;
  settings: Settings;
  actions: Action[];
  errors: ConfigFileError[];
  warnings: string[];
  /** The open repo's repo file in effect, when there is one (spec §8). */
  repoFile: RepoFileView | null;
  /** The ids of the unreviewed actions (spec §32.2). */
  unreviewed: string[];
}

/** Where a repo file stands (spec §8; Rust: `citadelle_core::Trust`). */
export type Trust = 'trusted' | 'untrusted' | 'ignored';

/** The repo file in effect (Rust: `RepoFileView`). */
export interface RepoFileView {
  trust: Trust;
  /** The hash of the version in effect; Trust and Ignore name it. */
  hash: string;
  /** The actions it defines, overrides included. */
  actionCount: number;
}

/** One action of the repo file in the trust review (Rust: `citadelle_core::ReviewAction`). */
export interface ReviewAction {
  id: string;
  label: string;
  /** The full command, inherited when not overridden; null if its target was removed. */
  command: string | null;
  isOverride: boolean;
}

/** One line of the diff against the latest trusted version (Rust: `citadelle_core::DiffLine`). */
export interface ReviewDiffLine {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

/** The trust review of the repo file in effect (Rust: `ReviewView`). */
export interface TrustReviewView {
  hash: string;
  actions: ReviewAction[];
  /** Against the latest trusted version, when there is one. */
  diff: ReviewDiffLine[] | null;
}

/** One batch of watcher changes in the repo at `root` (Rust: `RepoChanged`). */
export interface RepoChanged {
  root: string;
  changes: RepoChanges;
}

/** One row of the editor's inputs table (Rust: `citadelle_core::EditorInput`). */
export interface EditorInput {
  name: string;
  type: Input['type'];
  title: string;
  /** A text or branch default, or a choice's default option. */
  default: string;
  /** A choice's options. */
  options: string[];
  /** A checkbox's value when ticked. */
  value: string;
  /** A checkbox ticked by default. */
  checked: boolean;
}

/** Confirm: No, Yes, or Yes with a message (Rust: `EditorConfirm`). */
export type EditorConfirm = { kind: 'no' } | { kind: 'yes' } | { kind: 'message'; message: string };

/** Every field of one action as the editor holds it (spec §33.2; Rust: `EditorFields`). */
export interface EditorFields {
  id: string;
  label: string;
  description: string;
  command: string;
  places: Place[];
  multi: boolean;
  inputs: EditorInput[];
  confirm: EditorConfirm;
  icon: string;
  layout: ActionLayout;
  shortcut: string;
  enabled: boolean;
  output: 'log' | 'message';
  timeout: number | null;
  ai: boolean;
  detach: boolean;
}

/** The editor's fields a Test runs, built against the file its Save to names (spec §33.2). */
export interface TestDraft {
  fields: EditorFields;
  /** Built against the repo file rather than the user file. */
  toRepo: boolean;
}

/** The editor's fields and where they save: what its check and its Save both take. */
export interface EditorState {
  fields: EditorFields;
  /** A new action: its id is still editable and must not exist yet. */
  isNew: boolean;
  /** Saves to the repo file rather than the user file. */
  toRepo: boolean;
}

/** How `startRun` checks and runs an action beyond its id and selection. */
export interface StartRunOptions {
  /** Runs the editor's fields instead of the saved action (its Test, spec §33.2). */
  draft?: TestDraft | null;
  /** The command the window showed; the run is refused when it resolves differently. */
  expectedCommand?: string;
  /** The user confirmed it in the confirm or input dialog. */
  confirmed?: boolean;
  /** The action's fingerprint the window showed; refused when it changed since. */
  expectedFingerprint?: string;
}

/** One piece of the editor's preview (Rust: `citadelle_core::Part`). */
export type PreviewPart =
  | { kind: 'text'; text: string }
  | { kind: 'filled'; name: string; text: string }
  | { kind: 'missing'; name: string };

/** What the editor shows about its fields as they are typed (Rust: `EditorView`). */
export interface EditorView {
  /** By field name; an error blocks Save. */
  errors: Record<string, string>;
  warnings: Record<string, string>;
  /** Ticked places that can never fill a variable the command needs. */
  alwaysGreyed: { place: Place; variable: string }[];
  /** Selection variables no ticked place can fill: struck-through chips. */
  unfillable: string[];
  /** For an action from a lower layer, the fields its override writes. */
  overrideFields: string[] | null;
  /** The command for the selection the editor opened on; `null` without a repo. */
  preview: { parts: PreviewPart[]; status: string } | null;
}

/** Who made a config change; `form` is the action editor (Rust: `citadelle_core::Writer`). */
export type Writer = 'form' | 'cli' | 'mcp' | 'review';

/** One config change in the editor's History (spec §33.3; Rust: `ConfigChangeView`). */
export interface ConfigChangeView {
  id: string;
  /** UTC, RFC 3339. */
  time: string;
  writer: Writer;
  /** `"user"` or the repo file's path. */
  file: string;
  action: string;
  before: string;
  after: string;
  undoes?: string;
  /** Each field changed, both sides as TOML writes them; `null` where unset. */
  fields: { field: string; before: string | null; after: string | null }[];
  /** Undo works on it: the action's newest change in its file. */
  undoable: boolean;
}

/** The startup git check (spec §3). */
export type GitCheck = { ok: true; version: string } | { ok: false; message: string };

/**
 * The one typed layer between the frontend and Rust (spec §2). Every call to
 * the backend goes through it; tests swap in `MockCommands`.
 *
 * A failing command rejects with the message to show, as a string.
 */
@Service({ factory: () => new TauriCommands() })
export abstract class Commands {
  abstract branchTree(): Promise<BranchTreeSnapshot>;
  abstract treeWrite(action: TreeWrite, name: string): Promise<void>;
  /** `git worktree add` in the shown tab's repo. */
  abstract addWorktree(worktree: NewWorktree): Promise<void>;
  /** `git worktree remove`; without `force`, one with changes stays and answers `hasChanges`. */
  abstract removeWorktree(path: string, force: boolean): Promise<Removal>;
  /** Whether a linked worktree has uncommitted changes or untracked files. */
  abstract worktreeHasChanges(path: string): Promise<boolean>;
  /** `git worktree prune`. */
  abstract pruneWorktrees(): Promise<void>;
  abstract unlockWorktree(path: string): Promise<void>;
  abstract loadBranchTreeState(root: string): Promise<BranchTreeState>;
  abstract saveBranchTreeState(root: string, value: BranchTreeState): Promise<void>;
  /** Whether `root`'s history shows all branches, kept per repo (spec §14). */
  abstract loadAllBranches(root: string): Promise<boolean>;
  abstract saveAllBranches(root: string, all: boolean): Promise<void>;
  abstract checkGit(): Promise<GitCheck>;
  /** Opens the repo holding `path`; it becomes the open repo (the shown tab's). */
  abstract openRepo(path: string): Promise<Repo>;
  /** Locates the repo holding `path` for a tab and watches it, without opening it. */
  abstract watchRepo(path: string): Promise<Repo>;
  /** Stops watching the repo at `root`: its tab closed. */
  abstract unwatchRepo(root: string): Promise<void>;
  /** The shown tab has no repo: no repo is open, no repo file applies. */
  abstract closeRepo(): Promise<void>;
  /** The tabs saved in app state. */
  abstract loadTabs(): Promise<SavedTabs>;
  abstract saveTabs(tabs: SavedTabs): Promise<void>;
  /** The path the app was started on (`citadelle <path>`, spec §28.2), once; `null` without one. */
  abstract launchPath(): Promise<string | null>;
  /** Calls `listener` with the path a later `citadelle <path>` forwards to the running app. */
  abstract onOpenPath(listener: (path: string) => void): Promise<() => void>;
  /** The recent repos from app state, most recent first, missing ones marked (spec §11). */
  abstract recentRepos(): Promise<RecentRepo[]>;
  /** Takes a repo off the recent repos list. */
  abstract forgetRepo(path: string): Promise<void>;
  /** The open repo's current branch, or the commit a detached HEAD is at. */
  abstract headState(): Promise<HeadState>;
  /** Checks out a local branch with `git switch` (spec §18.1); rejects with git's message. */
  abstract switchBranch(branch: string): Promise<void>;
  /**
   * One page (`HISTORY_PAGE_SIZE` commits) of the open repo's history in
   * `scope` and `order`, from commit `skip` on. `withoutFiles` skips the
   * file counts (each `files` is 0), most of a page's cost: `fileCounts`
   * fills them in after.
   */
  abstract historyPage(
    scope: HistoryScope,
    order: HistoryOrder,
    skip: number,
    withoutFiles?: boolean,
  ): Promise<Commit[]>;
  /** The files each of these commits changed, as a history page counts them, in this order. */
  abstract fileCounts(shas: string[]): Promise<FileCount[]>;
  /** The side chains `merge` shows when it expands, one per later parent. */
  abstract mergeSides(merge: Commit): Promise<SideChain[]>;
  /**
   * The merges to expand, outermost first, so the collapsed history of
   * `scope` shows commit `sha`: empty when it shows already, `null` when the
   * scope lacks it.
   */
  abstract hidingMerges(scope: HistoryScope, sha: string): Promise<string[] | null>;
  /** How many files sit in each zone of the open repo. */
  abstract workingDirCounts(): Promise<WorkingDirCounts>;
  /** A refresh is about to read the views: the fingerprint becomes the gate's baseline (#167). */
  abstract repoRefreshing(): Promise<void>;
  /** Whether the open repo is as its last refresh read it (spec §23.6). */
  abstract repoUnchanged(): Promise<boolean>;
  /** One commit of the open repo: its header and file diffs (spec §15). */
  abstract commitDetails(sha: string): Promise<CommitDetails>;
  /** Both zones of the open repo's changes pane (spec §16.1). */
  abstract workingDirChanges(): Promise<WorkingDirChanges>;
  /** `git add` of whole files. */
  abstract stageFiles(paths: string[]): Promise<void>;
  /** `git restore --staged` of whole files (a rename passes both paths). */
  abstract unstageFiles(paths: string[]): Promise<void>;
  abstract stageAll(): Promise<void>;
  abstract unstageAll(): Promise<void>;
  /** Stages hunks or lines of one Unstaged file through `git apply --cached`. */
  abstract stageHunks(path: string, untracked: boolean, picks: HunkPick[]): Promise<void>;
  /** Unstages hunks or lines of one Staged file. */
  abstract unstageHunks(path: string, oldPath: string | null, picks: HunkPick[]): Promise<void>;
  /** Commits the Staged zone with `message` through `git commit -F` (spec §17.1). */
  abstract commit(message: string): Promise<void>;
  /**
   * Discards whole Unstaged files (spec §16.4): untracked ones to the Recycle
   * Bin, tracked ones through `git restore`.
   */
  abstract discardFiles(paths: string[]): Promise<void>;
  /** Discards hunks or lines of one Unstaged file: the reverse patch on the working tree. */
  abstract discardHunks(path: string, untracked: boolean, picks: HunkPick[]): Promise<void>;
  /** The window layout from app state. */
  abstract loadLayout(): Promise<Layout>;
  abstract saveLayout(layout: Layout): Promise<void>;
  /** Calls `listener` with the layout the other window saved; resolves to an unsubscribe. */
  abstract onLayoutChanged(listener: (layout: Layout) => void): Promise<() => void>;
  /** Loads the config files and starts watching them. */
  abstract loadConfig(): Promise<ConfigView>;
  /** Calls `listener` with the new config after every reload; resolves to an unsubscribe. */
  abstract onConfigChanged(listener: (view: ConfigView) => void): Promise<() => void>;
  /** Calls `listener` with every batch of changes a tab's repo watcher sees (spec §23.1). */
  abstract onRepoChanged(listener: (changed: RepoChanged) => void): Promise<() => void>;
  /** Saves `[settings] theme`; the change comes back through `onConfigChanged`. */
  abstract setTheme(theme: Theme): Promise<void>;
  /** Calls `listener` with the OS light or dark choice now and on each change; resolves to an unsubscribe. */
  abstract watchOsTheme(listener: (theme: ResolvedTheme) => void): Promise<() => void>;
  abstract setAiActions(enabled: boolean): Promise<void>;
  /** Saves `[settings] time_format`; the change comes back through `onConfigChanged`. */
  abstract setTimeFormat(format: TimeFormat): Promise<void>;
  /** Saves `[settings] graph`; the change comes back through `onConfigChanged`. */
  abstract setGraph(enabled: boolean): Promise<void>;
  /** Saves `[settings] collapse_merges`; the change comes back through `onConfigChanged`. */
  abstract setCollapseMerges(enabled: boolean): Promise<void>;
  /** Saves `[settings] branch_tree_per_repo`; the change comes back through `onConfigChanged`. */
  abstract setBranchTreePerRepo(enabled: boolean): Promise<void>;
  /** Saves `[settings] group_worktree_tabs`; the change comes back through `onConfigChanged`. */
  abstract setGroupWorktreeTabs(enabled: boolean): Promise<void>;
  /** Saves `[settings] graph_width`; the change comes back through `onConfigChanged`. */
  abstract setGraphWidth(width: GraphWidth): Promise<void>;
  /** Saves `[settings] graph_glow`; the change comes back through `onConfigChanged`. */
  abstract setGraphGlow(glow: GraphGlow): Promise<void>;
  /** The OS regional format history dates follow. */
  abstract dateLocale(): Promise<DateLocale>;
  /** Read-only resolution of any effective action, even off or untrusted. Never a run path. */
  abstract actionDetail(id: string, selection: Selection): Promise<PlacedAction>;
  /** Null opens the user file; an id opens its latest applied file entry. */
  abstract openConfigFile(id: string | null): Promise<void>;
  /** Opens the third-party notices file the installer ships. */
  abstract openLicenses(): Promise<void>;
  /** Discovers the CSS snippets and loads the enabled ones. */
  abstract loadSnippets(): Promise<SnippetsView>;
  /** Calls `listener` with the snippets after every change; resolves to an unsubscribe. */
  abstract onSnippetsChanged(listener: (view: SnippetsView) => void): Promise<() => void>;
  /** Saves a snippet's activation; the change comes back through `onSnippetsChanged`. */
  abstract setSnippetEnabled(name: string, enabled: boolean): Promise<void>;
  /** Saves a dragged order listing every snippet once; the change comes back through `onSnippetsChanged`. */
  abstract setSnippetOrder(names: string[]): Promise<void>;
  /** Returns the snippets to alphabetical order; the change comes back through `onSnippetsChanged`. */
  abstract resetSnippetOrder(): Promise<void>;
  /** Suspends or resumes all snippets; the change comes back through `onSnippetsChanged`. */
  abstract setSnippetsSuspended(suspended: boolean): Promise<void>;
  /** Opens the snippets folder in the file manager. */
  abstract openSnippetsFolder(): Promise<void>;
  /** Opens the app's log folder in the file manager (#192). */
  abstract openLogFolder(): Promise<void>;
  /** Writes an uncaught frontend error to the log file (#192). */
  abstract logFrontendError(message: string): Promise<void>;
  /** Checks for a newer Citadelle (#198): the update, or `null` when up to date. */
  abstract checkForUpdate(): Promise<AvailableUpdate | null>;
  /** Installs the update the last check found once its signature checks out, then relaunches. */
  abstract installUpdate(): Promise<void>;
  /** Opens an http(s) link in the default browser, e.g. from the release notes. */
  abstract openLink(url: string): Promise<void>;
  /** The running Citadelle's version, e.g. `0.1.0`. */
  abstract appVersion(): Promise<string>;
  /** Opens the main window's developer tools, to inspect the parts a snippet targets. */
  abstract openDevtools(): Promise<void>;
  /** Checks the enabled snippets as saved now, one entry per file; changes nothing. */
  abstract checkSnippets(): Promise<SnippetCheck[]>;
  /** The Command line section of Settings (spec §28.3). */
  abstract commandLineState(): Promise<CommandLineState>;
  /** Add to PATH (`true`) or Remove from PATH on the user PATH; answers the new state. */
  abstract setOnPath(on: boolean): Promise<CommandLineState>;
  /** Writes (`true`) or deletes `cit.cmd` next to `citadelle.exe`; answers the new state. */
  abstract setCitAlias(on: boolean): Promise<CommandLineState>;
  /** The trust review of the open repo's repo file; `null` when there is nothing to review. */
  abstract repoFileReview(): Promise<TrustReviewView | null>;
  /** Trusts the repo file version `hash`; rejects when the file changed since the review. */
  abstract trustRepoFile(hash: string): Promise<void>;
  /** Ignores the repo file version `hash`; rejects when the file changed since the review. */
  abstract ignoreRepoFile(hash: string): Promise<void>;
  /** The `place` actions in place order, resolved for `selection` or greyed out. */
  abstract placeActions(place: LaunchPlace, selection: Selection): Promise<PlacedAction[]>;
  /** The `commit-box` actions, resolved or greyed out (the window adds "Nothing staged"). */
  abstract commitBoxActions(): Promise<PlacedAction[]>;
  /**
   * The command the action `id` of `place` runs for `selection` with these
   * input values (the input dialog's live command); rejects with the
   * greyed-out reason.
   */
  abstract resolveCommand(
    place: LaunchPlace,
    id: string,
    selection: Selection,
    values: InputValues,
    draft?: TestDraft | null,
  ): Promise<string>;
  /**
   * Starts the action `id` of `place` as run `runId`, its inputs filled from
   * `values`; its output and end arrive through `onRunOutput` and
   * `onRunEnded`. Rejects when it can't start.
   */
  abstract startRun(
    runId: number,
    place: LaunchPlace,
    id: string,
    selection: Selection,
    values: InputValues,
    options?: StartRunOptions,
  ): Promise<RunStarted>;
  /** The editor's live check and preview of its fields for `selection` (spec §33.2). */
  abstract editorView(edit: EditorState, selection: Selection): Promise<EditorView>;
  /** Saves the editor's fields with writer `form`; rejects with the refusal. */
  abstract saveEditorFields(edit: EditorState, unreviewedChanges: string[]): Promise<void>;
  /** Writes `enabled = false` to the file holding the action (spec §33.4). */
  abstract disableAction(id: string): Promise<void>;
  /** Removes a built-in's override from the user file. */
  abstract resetAction(id: string): Promise<void>;
  /** The action's config changes, newest first (spec §33.3). */
  abstract actionHistory(id: string): Promise<ConfigChangeView[]>;
  /** Undoes one config change; rejects when the action changed since. */
  abstract undoChange(changeId: string): Promise<void>;
  /** The open repo's local branch names, A to Z (a `branch` input's picker). */
  abstract localBranches(): Promise<string[]>;
  /** Kills the run going in the repo at `root`; it ends as cancelled. */
  abstract cancelRun(root: string): Promise<void>;
  /** The operation in progress in the open repo (spec ?24). */
  abstract operation(): Promise<Operation | null>;
  /** Starts a banner step through the one-run slot and Run log. */
  abstract startOperationRun(
    runId: number,
    step: OperationStep,
    message: string,
  ): Promise<RunStarted>;
  abstract markResolved(path: string): Promise<void>;
  abstract openFile(path: string): Promise<void>;
  /** Removes the open repo's leftover `index.lock`. */
  abstract removeIndexLock(): Promise<void>;
  abstract onRunOutput(listener: (output: RunOutput) => void): Promise<() => void>;
  abstract onRunEnded(listener: (ended: RunEnded) => void): Promise<() => void>;
  abstract copyText(text: string): Promise<void>;
  /** The folder picker; `null` when the user cancels. */
  abstract pickFolder(): Promise<string | null>;
  abstract minimizeWindow(): Promise<void>;
  abstract toggleMaximizeWindow(): Promise<void>;
  abstract closeWindow(): Promise<void>;
  /** Shows the Settings window, or brings it forward (spec §27). */
  abstract openSettingsWindow(): Promise<void>;
  /** From the Settings window: brings the main window forward and opens the Actions list there. */
  abstract showActionsList(): Promise<void>;
  /** In the main window: calls `listener` when the Settings window asks for the Actions list. */
  abstract onShowActionsList(listener: () => void): Promise<() => void>;
  /** From the Settings window: brings the main window forward and checks for updates there. */
  abstract showUpdateCheck(): Promise<void>;
  /** In the main window: calls `listener` when the Settings window asks for an update check. */
  abstract onShowUpdateCheck(listener: () => void): Promise<() => void>;
  /** In the Settings window: calls `listener` each time the window is shown. */
  abstract onSettingsShown(listener: () => void): Promise<() => void>;
}
