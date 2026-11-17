import { Service } from '@angular/core';

import { TauriCommands } from './tauri-commands';

/** An open repo, as `git rev-parse` locates it (Rust: `citadelle_git::Repo`). */
export interface Repo {
  /** The working tree root, with forward slashes. */
  root: string;
  gitDir: string;
  commonDir: string;
}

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
  refs: RefChip[];
}

/** Files per zone, for the working-directory row (Rust: `citadelle_git::WorkingDirCounts`). */
export interface WorkingDirCounts {
  unstaged: number;
  staged: number;
}

/**
 * Which commits the history list shows (spec §14; Rust: `citadelle_git::HistoryScope`).
 * One value the history view is built from; new scopes are new variants.
 */
export type HistoryScope = { kind: 'head' };

/** The default history scope: `git log HEAD`. */
export const HEAD_SCOPE: HistoryScope = { kind: 'head' };

/** Commits per history page (spec §3); matches `HISTORY_PAGE_SIZE` in the app crate. */
export const HISTORY_PAGE_SIZE = 500;

import type { Theme } from '../theme';

export type { Theme };

/** The effective `[settings]` (Rust: `citadelle_core::Settings`). */
export interface Settings {
  theme: Theme;
  aiActions: boolean;
}

/** An effective action (Rust: `citadelle_core::Action`); later slices use more of it. */
export interface Action {
  id: string;
  layer: 'builtIn' | 'user' | 'repo';
  label: string;
  description: string | null;
  command: string;
  places: string[];
  multi: boolean;
  icon: string | null;
  shortcut: string | null;
  enabled: boolean;
  timeout: number | null;
  ai: boolean;
}

/** What fills an action's variables (Rust: `citadelle_core::Selection`). */
export type Selection = { kind: 'nothing' } | { kind: 'commits'; shas: string[] };

/** An action as a place shows it for the current selection (Rust: `PlacedAction`). */
export interface PlacedAction extends Action {
  /** The resolved command, when it can run for the selection. */
  resolved: string | null;
  /** Why it can't (spec §6.5), apart from another run going. */
  greyed: string | null;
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
  { kind: 'exited'; code: number } | { kind: 'timedOut'; seconds: number } | { kind: 'cancelled' };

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
}

/** A config file that fails to load, with the shared error text (spec §5.5). */
export interface ConfigFileError {
  file: string;
  message: string;
}

/** The config as the backend has it after every load (Rust: `ConfigView`). */
export interface ConfigView {
  settings: Settings;
  actions: Action[];
  errors: ConfigFileError[];
  warnings: string[];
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
  abstract checkGit(): Promise<GitCheck>;
  /** Opens the repo holding `path`; it becomes the open repo. */
  abstract openRepo(path: string): Promise<Repo>;
  /** One page (`HISTORY_PAGE_SIZE` commits) of the open repo's history in `scope`, from commit `skip` on. */
  abstract historyPage(scope: HistoryScope, skip: number): Promise<Commit[]>;
  /** How many files sit in each zone of the open repo. */
  abstract workingDirCounts(): Promise<WorkingDirCounts>;
  /** Loads the config files and starts watching them. */
  abstract loadConfig(): Promise<ConfigView>;
  /** Calls `listener` with the new config after every reload; resolves to an unsubscribe. */
  abstract onConfigChanged(listener: (view: ConfigView) => void): Promise<() => void>;
  /** Saves `[settings] theme`; the change comes back through `onConfigChanged`. */
  abstract setTheme(theme: Theme): Promise<void>;
  /** The toolbar actions, resolved for `selection` or greyed out. */
  abstract toolbarActions(selection: Selection): Promise<PlacedAction[]>;
  /**
   * Starts the toolbar action `id` as run `runId`; its output and end arrive
   * through `onRunOutput` and `onRunEnded`. Rejects when it can't start.
   */
  abstract startRun(runId: number, id: string, selection: Selection): Promise<RunStarted>;
  /** Kills the run going; it ends as cancelled. */
  abstract cancelRun(): Promise<void>;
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
}
