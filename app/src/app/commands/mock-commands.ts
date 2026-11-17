import {
  Commands,
  Commit,
  CommitDetails,
  GitCheck,
  HISTORY_PAGE_SIZE,
  HistoryScope,
  Repo,
  WorkingDirCounts,
} from './commands';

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
  calls: string[] = [];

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
