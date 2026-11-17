import { Service, computed, inject, signal } from '@angular/core';

import {
  Commands,
  Commit,
  CommitDetails,
  HEAD_SCOPE,
  HISTORY_PAGE_SIZE,
  HistoryScope,
  Repo,
  WorkingDirCounts,
} from './commands/commands';
import {
  HistorySelection,
  WORKING_DIR,
  click,
  keepBySha,
  selectedShas,
} from './history-list/history-selection';
import { touchesHistory, touchesZones } from './refresh/repo-changes';
import { ViewSync } from './refresh/view-sync';

/** How many commits' details stay in memory for quick reselection. */
const DETAILS_CACHE_SIZE = 50;

/** The window's state: the git check, the open repo and its history (spec §11, §14). */
@Service()
export class RepoStore {
  private readonly commands = inject(Commands);
  private readonly sync = inject(ViewSync);

  /** False until the startup git check has answered; nothing opens before. */
  readonly gitChecked = signal(false);
  /** Set when git is missing or too old; the window then opens no repo (spec §3). */
  readonly gitProblem = signal<string | null>(null);
  readonly repo = signal<Repo | null>(null);
  /** The one value the history list is built from (spec §14); `HEAD` for now. */
  readonly scope = signal<HistoryScope>(HEAD_SCOPE);
  /** The loaded commits of the scope, in git's order (newest first). */
  readonly commits = signal<Commit[]>([]);
  /** True once a page came back short: the scope has no more commits. */
  readonly historyComplete = signal(false);
  /** The counts on the working-directory row; `null` until read. */
  readonly counts = signal<WorkingDirCounts | null>(null);
  readonly selection = signal<HistorySelection>(click(WORKING_DIR));
  /** The selected commits, oldest first (`${shas}`). */
  readonly selectedShas = computed(() => selectedShas(this.selection(), this.commits()));
  /** The selected commit's SHA when exactly one commit is selected. */
  readonly detailsSha = computed(() => {
    const shas = this.selectedShas();
    return shas.length === 1 && !this.selection().rows.has(WORKING_DIR) ? shas[0] : null;
  });
  /** The details of `detailsSha`, once read; `null` while loading. */
  readonly details = signal<CommitDetails | null>(null);
  /** The latest failure, shown as a toast. */
  readonly toast = signal<string | null>(null);

  /** The repo folder's name, for the top bar. */
  readonly repoName = computed(() => this.repo()?.root.split('/').filter(Boolean).at(-1) ?? null);

  /** Details already read, by SHA: a commit never changes (spec §15). */
  private readonly detailsCache = new Map<string, CommitDetails>();
  /** The page being read, so scrolling asks for one page at a time. */
  private loading: Promise<void> | null = null;
  /** Bumped on every repo switch, so a late page from the old repo is dropped. */
  private generation = 0;
  /** Bumped on every refresh, so a page read before it is dropped. */
  private refreshes = 0;

  constructor() {
    // The history and the working-directory row follow the repo (spec §23.3).
    this.sync.addView((changes) => {
      if (touchesHistory(changes)) return this.readHistory();
      if (touchesZones(changes)) return this.readCounts();
      return undefined;
    });
  }

  /** Runs the startup git check. */
  async start(): Promise<void> {
    const check = await this.commands.checkGit();
    this.gitProblem.set(check.ok ? null : check.message);
    this.gitChecked.set(true);
  }

  /** Asks for a folder and opens the repo holding it, with its first history page. */
  async openFolder(): Promise<void> {
    if (!this.gitChecked() || this.gitProblem()) return;
    const path = await this.commands.pickFolder();
    if (path === null) return;
    let repo: Repo;
    try {
      repo = await this.commands.openRepo(path);
    } catch (message) {
      this.toast.set(String(message));
      return;
    }
    // Once opened, the backend has switched repo: the window follows at once
    // (spec §11, switching replaces everything), even if a read below fails.
    this.generation++;
    this.loading = null;
    this.repo.set(repo);
    this.sync.follow(repo.root);
    this.scope.set(HEAD_SCOPE);
    this.commits.set([]);
    this.historyComplete.set(false);
    this.counts.set(null);
    this.detailsCache.clear();
    this.select(click(WORKING_DIR));
    this.toast.set(null);
    await Promise.all([this.loadMore(), this.refreshCounts()]);
  }

  /** Loads the scope's next page, unless one is loading or the history is complete. */
  loadMore(): Promise<void> {
    if (!this.repo() || this.historyComplete()) return Promise.resolve();
    if (!this.loading) {
      const loading = this.loadPage().finally(() => {
        if (this.loading === loading) this.loading = null;
      });
      this.loading = loading;
    }
    return this.loading;
  }

  /** Reloads the history and the working-directory counts; a failure shows as a toast. */
  async refresh(): Promise<void> {
    const generation = this.generation;
    try {
      await this.readHistory();
    } catch (message) {
      if (generation === this.generation) this.toast.set(String(message));
    }
  }

  /**
   * Reads the history again from its first page, as many pages as were
   * loaded, and the working-directory counts. The selection follows its
   * commits by SHA (spec §23.4). Rejects when a read fails.
   */
  private async readHistory(): Promise<void> {
    if (!this.repo()) return;
    const generation = this.generation;
    const refresh = ++this.refreshes;
    this.loading = null;
    const current = () => generation === this.generation && refresh === this.refreshes;
    const pages = Math.max(1, Math.ceil(this.commits().length / HISTORY_PAGE_SIZE));
    const [history, counts] = await Promise.all([
      this.readPages(pages),
      this.commands.workingDirCounts(),
    ]);
    if (!current()) return;
    const before = this.commits();
    this.commits.set(history.commits);
    this.historyComplete.set(history.complete);
    this.counts.set(counts);
    this.selection.set(keepBySha(this.selection(), before, history.commits));
    await this.loadDetails();
  }

  /** The scope's first `pages` pages, stopping at a short one. */
  private async readPages(pages: number): Promise<{ commits: Commit[]; complete: boolean }> {
    const commits: Commit[] = [];
    for (let i = 0; i < pages; i++) {
      const page = await this.commands.historyPage(this.scope(), commits.length);
      commits.push(...page);
      if (page.length < HISTORY_PAGE_SIZE) return { commits, complete: true };
    }
    return { commits, complete: false };
  }

  /** Selects these rows and reads the commit details when one commit is selected. */
  select(selection: HistorySelection): Promise<void> {
    this.selection.set(selection);
    return this.loadDetails();
  }

  /**
   * Selects the commit with this SHA (a clicked parent, spec §15), reading
   * more history pages until it is loaded; does nothing if the scope lacks it.
   */
  async selectSha(sha: string): Promise<void> {
    const generation = this.generation;
    for (;;) {
      const row = this.commits().findIndex((commit) => commit.sha === sha);
      if (row >= 0) return this.select(click(row));
      if (this.historyComplete()) return;
      await this.loadMore();
      if (generation !== this.generation) return;
    }
  }

  dismissToast(): void {
    this.toast.set(null);
  }

  private async loadPage(): Promise<void> {
    const generation = this.generation;
    const refresh = this.refreshes;
    try {
      const page = await this.commands.historyPage(this.scope(), this.commits().length);
      if (generation !== this.generation || refresh !== this.refreshes) return;
      this.commits.update((commits) => [...commits, ...page]);
      if (page.length < HISTORY_PAGE_SIZE) this.historyComplete.set(true);
    } catch (message) {
      if (generation !== this.generation) return;
      // Stop paging: scrolling would only repeat the failure.
      this.historyComplete.set(true);
      this.toast.set(String(message));
    }
  }

  private async loadDetails(): Promise<void> {
    const sha = this.detailsSha();
    const cached = sha === null ? undefined : this.detailsCache.get(sha);
    this.details.set(cached ?? null);
    if (sha === null || cached) return;
    const generation = this.generation;
    // A late answer is dropped: the repo switched or the selection moved on.
    const current = () => generation === this.generation && this.detailsSha() === sha;
    try {
      const details = await this.commands.commitDetails(sha);
      if (generation !== this.generation) return;
      this.cacheDetails(details);
      if (current()) this.details.set(details);
    } catch (message) {
      if (current()) this.toast.set(String(message));
    }
  }

  private cacheDetails(details: CommitDetails): void {
    this.detailsCache.set(details.sha, details);
    if (this.detailsCache.size > DETAILS_CACHE_SIZE) {
      this.detailsCache.delete(this.detailsCache.keys().next().value!);
    }
  }

  /** Reads the working-directory row's counts again, after a change to the zones. */
  async refreshCounts(): Promise<void> {
    const generation = this.generation;
    try {
      await this.readCounts();
    } catch (message) {
      if (generation === this.generation) this.toast.set(String(message));
    }
  }

  private async readCounts(): Promise<void> {
    const generation = this.generation;
    const counts = await this.commands.workingDirCounts();
    if (generation === this.generation) this.counts.set(counts);
  }
}
