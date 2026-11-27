import { Service, computed, effect, inject, signal, untracked } from '@angular/core';

import {
  Commands,
  Commit,
  CommitDetails,
  HEAD_SCOPE,
  HISTORY_PAGE_SIZE,
  HeadState,
  HistoryOrder,
  HistoryScope,
  RecentRepo,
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
import { Layout, extendLayout } from './history-list/lane-layout';
import { KeptMerges, MergeStore } from './history-list/merge-store';
import { touchesHistory, touchesZones } from './refresh/repo-changes';
import { ConfigStore } from './config-store';
import { KeptView, RepoViews } from './refresh/repo-views';
import { ViewSync } from './refresh/view-sync';
import { CurrentSelection } from './current-selection';

/** The history's part of a tab's kept view (`docs/spec/tabs.md`). */
interface KeptHistory {
  scope: HistoryScope;
  pages: Commit[];
  merges: KeptMerges;
  complete: boolean;
  counts: WorkingDirCounts | null;
  head: HeadState | null;
  selection: HistorySelection;
  externalDetailsSha: string | null;
  details: CommitDetails | null;
  detailsCache: ReadonlyMap<string, CommitDetails>;
}

/** How many commits' details stay in memory for quick reselection. */
const DETAILS_CACHE_SIZE = 50;

/**
 * The window's state: the git check, the recent repos, the open repo, where
 * its HEAD points and its history (spec §11, §14, §18).
 */
@Service()
export class RepoStore {
  private readonly currentSelection = inject(CurrentSelection);
  private readonly commands = inject(Commands);
  private readonly sync = inject(ViewSync);
  private readonly config = inject(ConfigStore);
  /** The parts of the view a repo switch replaces together. */
  readonly views = inject(RepoViews);

  /** False until the startup git check has answered; nothing opens before. */
  readonly gitChecked = signal(false);
  /** Set when git is missing or too old; the window then opens no repo (spec §3). */
  readonly gitProblem = signal<string | null>(null);
  readonly repo = signal<Repo | null>(null);
  /** The recent repos, most recent first, missing ones marked (spec §11). */
  readonly recent = signal<RecentRepo[]>([]);
  /** The open repo's current branch or detached commit; `null` until read. */
  readonly head = signal<HeadState | null>(null);
  /** The one value the history list is built from: HEAD, one branch or all branches (spec §14). */
  readonly scope = signal<HistoryScope>(HEAD_SCOPE);
  /**
   * Topological with the graph on, so children stay above their parents,
   * and along first parents only with merges collapsed (spec §14).
   */
  readonly order = computed<HistoryOrder>(() => {
    if (!this.config.graph()) return 'default';
    return this.config.collapseMerges() ? 'firstParent' : 'topo';
  });
  /** The scope's pages read so far, in `order` (newest first). */
  private readonly pages = signal<Commit[]>([]);
  /** The merges expanded now and their sides (spec §14). */
  private readonly merges: MergeStore = new MergeStore({
    commands: this.commands,
    order: this.order,
    scope: this.scope,
    pages: this.pages,
    commits: computed(() => this.commits()),
    selectedShas: computed(() => this.selectedShas()),
    generation: () => this.generation,
    fail: (message) => this.toast.set(String(message)),
    changeRows: (change) => this.changeRows(change),
    select: (selection) => this.select(selection),
  });
  /** The history list's rows (newest first): the pages, expanded merges' sides under them. */
  readonly commits = computed(() => this.merges.rows()?.commits ?? this.pages());
  /**
   * The graph's rows, one per row of `commits`, `null` with the graph off.
   * Lays out only from where the rows changed: a new page, an expanded or
   * collapsed merge. Lane 0 follows HEAD's first-parent chain, or the
   * viewed branch's.
   */
  readonly graph = computed(() => {
    if (this.order() === 'default') return null;
    const main = this.scope().kind === 'branch' ? 'first' : 'head';
    this.layout = extendLayout(this.layout, this.merges.rows()?.lanes ?? this.pages(), main);
    return this.layout.rows;
  });
  /** True once a page came back short: the scope has no more commits. */
  readonly historyComplete = signal(false);
  /** The counts on the working-directory row; `null` until read. */
  readonly counts = signal<WorkingDirCounts | null>(null);
  readonly selection = signal<HistorySelection>(click(WORKING_DIR));
  readonly externalDetailsSha = signal<string | null>(null);
  /** The selected commits, oldest first (`${shas}`). */
  readonly selectedShas = computed(() => selectedShas(this.selection(), this.commits()));
  /** The selected commit's SHA when exactly one commit is selected. */
  readonly detailsSha = computed(() => {
    if (this.externalDetailsSha()) return this.externalDetailsSha();
    const shas = this.selectedShas();
    return shas.length === 1 && !this.selection().rows.has(WORKING_DIR) ? shas[0] : null;
  });
  /** The details of `detailsSha`, once read; `null` while loading. */
  readonly details = signal<CommitDetails | null>(null);
  /** The latest failure, shown as a toast. */
  readonly toast = signal<string | null>(null);

  /** The repo folder's name, for the title bar. */
  readonly repoName = computed(() => this.repo()?.root.split('/').filter(Boolean).at(-1) ?? null);

  /** Details already read, by SHA: a commit never changes (spec §15). */
  private readonly detailsCache = new Map<string, CommitDetails>();
  /** The page being read, so scrolling asks for one page at a time. */
  private loading: Promise<void> | null = null;
  /** Bumped on every repo switch, so a late page from the old repo is dropped. */
  private generation = 0;
  /** Bumped on every refresh, so a page read before it is dropped. */
  private refreshes = 0;
  private scopeRequest = 0;
  /** The graph laid out so far, which the next page continues. */
  private layout: Layout | null = null;
  /** The reads a fresh repo opens with; `openPath` waits for them. */
  private firstRead: Promise<void> = Promise.resolve();

  constructor() {
    this.views.register<KeptHistory>('history', {
      save: () => this.saveHistory(),
      restore: (kept) => this.restoreHistory(kept),
      reset: (root) => this.resetHistory(root),
    });
    // A change of order reads the loaded history again in the new one.
    let order = untracked(this.order);
    effect(() => {
      const next = this.order();
      if (next === order) return;
      order = next;
      untracked(() => {
        this.merges.collapseAll();
        void this.refresh();
      });
    });
    // The history and the working-directory row follow the repo (spec §23.3).
    // A ref change also moves HEAD.
    this.sync.addView((changes) => {
      if (touchesHistory(changes)) return Promise.all([this.readHistory(), this.readHead()]).then();
      if (touchesZones(changes)) return this.readCounts();
      return undefined;
    });
  }

  /** Startup (spec §3, §11): the git check, then the recent repos. The tabs open after it. */
  async start(): Promise<void> {
    const check = await this.commands.checkGit();
    this.gitProblem.set(check.ok ? null : check.message);
    this.gitChecked.set(true);
    if (!check.ok) return;
    await this.loadRecent();
  }

  /** Reads the recent repos list again, missing marks included. */
  async loadRecent(): Promise<void> {
    try {
      this.recent.set(await this.commands.recentRepos());
    } catch (message) {
      this.toast.set(String(message));
    }
  }

  /** Takes a repo off the recent repos list (a missing repo's Remove entry). */
  async forgetRepo(path: string): Promise<void> {
    try {
      await this.commands.forgetRepo(path);
    } catch (message) {
      this.toast.set(String(message));
    }
    await this.loadRecent();
  }

  /**
   * Opens the repo holding `path`; it goes first on the recent repos list.
   * With `kept` (a tab shown again), every part of the view comes back as it
   * was and the caller refreshes it; otherwise the first history page, the
   * counts and HEAD are read. Not a repo: a toast, the current repo kept,
   * and false.
   */
  async openPath(path: string, kept: KeptView | null = null): Promise<boolean> {
    if (!this.gitChecked() || this.gitProblem()) return false;
    let repo: Repo;
    try {
      repo = await this.commands.openRepo(path);
    } catch (message) {
      this.toast.set(String(message));
      return false;
    }
    // Once opened, the backend has switched repo: the window follows at once
    // (spec §11, switching replaces everything), even if a read below fails.
    this.repo.set(repo);
    this.sync.follow(repo.root);
    this.toast.set(null);
    this.views.switchTo(repo.root, kept);
    await this.firstRead;
    await this.loadRecent();
    return true;
  }

  /** The shown tab has no repo (empty or missing): the window shows none. */
  async closeRepo(): Promise<void> {
    this.repo.set(null);
    this.sync.follow(null);
    this.toast.set(null);
    this.views.switchTo(null, null);
    this.currentSelection.set({ kind: 'nothing' }, 'history');
    try {
      await this.commands.closeRepo();
    } catch (message) {
      this.toast.set(String(message));
    }
  }

  /** The history's part of a tab's kept view. */
  private saveHistory(): KeptHistory {
    return {
      scope: this.scope(),
      pages: this.pages(),
      merges: this.merges.save(),
      complete: this.historyComplete(),
      counts: this.counts(),
      head: this.head(),
      selection: this.selection(),
      externalDetailsSha: this.externalDetailsSha(),
      details: this.details(),
      detailsCache: new Map(this.detailsCache),
    };
  }

  private restoreHistory(kept: KeptHistory): void {
    this.generation++;
    this.loading = null;
    this.scopeRequest++;
    this.layout = null;
    this.scope.set(kept.scope);
    this.pages.set(kept.pages);
    this.merges.restore(kept.merges);
    this.historyComplete.set(kept.complete);
    this.counts.set(kept.counts);
    this.head.set(kept.head);
    this.selection.set(kept.selection);
    this.externalDetailsSha.set(kept.externalDetailsSha);
    this.details.set(kept.details);
    this.detailsCache.clear();
    for (const [sha, details] of kept.detailsCache) this.detailsCache.set(sha, details);
    this.publishSelection();
    this.firstRead = Promise.resolve();
  }

  /** Another repo (or none) shows with nothing kept: the history empties and `root` is read. */
  private resetHistory(root: string | null): void {
    this.generation++;
    this.loading = null;
    this.scopeRequest++;
    this.scope.set(HEAD_SCOPE);
    this.externalDetailsSha.set(null);
    this.pages.set([]);
    this.merges.reset();
    this.historyComplete.set(false);
    this.counts.set(null);
    this.head.set(null);
    this.details.set(null);
    this.detailsCache.clear();
    this.selection.set(click(WORKING_DIR));
    if (root === null) {
      this.firstRead = Promise.resolve();
      return;
    }
    void this.select(click(WORKING_DIR));
    this.firstRead = Promise.all([
      this.loadMore(),
      this.refreshCounts(),
      this.refreshHead(),
    ]).then();
  }

  /** Reads where HEAD points again; a failure shows as a toast. */
  async refreshHead(): Promise<void> {
    const generation = this.generation;
    try {
      await this.readHead();
    } catch (message) {
      if (generation === this.generation) this.toast.set(String(message));
    }
  }

  private async readHead(): Promise<void> {
    if (!this.repo()) return;
    const generation = this.generation;
    const head = await this.commands.headState();
    if (generation === this.generation) this.head.set(head);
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
    const pages = Math.max(1, Math.ceil(this.pages().length / HISTORY_PAGE_SIZE));
    const [history, counts] = await Promise.all([
      this.readPages(pages),
      this.commands.workingDirCounts(),
    ]);
    if (!current()) return;
    const before = this.commits();
    this.pages.set(history.commits);
    this.historyComplete.set(history.complete);
    this.counts.set(counts);
    this.selection.set(keepBySha(this.selection(), before, this.commits()));
    if (this.currentSelection.source() === 'history') this.publishSelection();
    await this.loadDetails();
  }

  /** The scope's first `pages` pages, stopping at a short one. */
  private async readPages(pages: number): Promise<{ commits: Commit[]; complete: boolean }> {
    const scope = this.scope();
    const commits: Commit[] = [];
    for (let i = 0; i < pages; i++) {
      const page = await this.commands.historyPage(scope, this.order(), commits.length);
      commits.push(...page);
      if (page.length < HISTORY_PAGE_SIZE) return { commits, complete: true };
    }
    return { commits, complete: false };
  }

  /** Selects these rows and reads the commit details when one commit is selected. */
  select(selection: HistorySelection, publish = true): Promise<void> {
    ++this.scopeRequest;
    this.externalDetailsSha.set(null);
    this.selection.set(selection);
    if (publish) this.publishSelection();
    return this.loadDetails();
  }

  /** A tree branch changes scope; its tip is selected without checking out. */
  async viewBranch(name: string, sha: string): Promise<void> {
    const request = ++this.scopeRequest;
    await this.changeScope({ kind: 'branch', name });
    if (request !== this.scopeRequest) return;
    await this.showCommit(sha, false);
  }

  /** The All branches scope, switched from the top of the history list. */
  async viewAll(): Promise<void> {
    ++this.scopeRequest;
    this.currentSelection.set({ kind: 'nothing' }, 'history');
    await this.changeScope({ kind: 'all' });
  }

  async returnToHead(): Promise<void> {
    ++this.scopeRequest;
    this.currentSelection.set({ kind: 'nothing' }, 'history');
    await this.changeScope(HEAD_SCOPE);
  }

  private async changeScope(scope: HistoryScope): Promise<void> {
    this.refreshes++;
    this.loading = null;
    this.scope.set(scope);
    this.pages.set([]);
    this.merges.collapseAll();
    this.historyComplete.set(false);
    this.externalDetailsSha.set(null);
    this.selection.set(click(WORKING_DIR));
    this.details.set(null);
    await this.loadMore();
  }

  /**
   * Tags and stashes can show details without replacing the current scope.
   * A loaded commit is selected in the list, the merges hiding it expanded
   * first (spec §14).
   */
  async showCommit(sha: string, publish = true): Promise<void> {
    const request = ++this.scopeRequest;
    const merges = this.rowOf(sha) < 0 ? await this.merges.hidingMerges(sha) : [];
    if (request !== this.scopeRequest) return;
    if (merges?.length && this.rowOf(merges[0]) >= 0) {
      for (const merge of merges) if (!(await this.merges.expand(merge))) break;
      if (request !== this.scopeRequest) return;
    }
    const row = this.rowOf(sha);
    if (row >= 0) return this.select(click(row), publish);
    this.externalDetailsSha.set(sha);
    if (publish) this.currentSelection.set({ kind: 'commits', shas: [sha] }, 'branches');
    await this.loadDetails();
  }

  private publishSelection(): void {
    const shas = this.selectedShas();
    this.currentSelection.set(
      shas.length ? { kind: 'commits', shas: [...shas] } : { kind: 'nothing' },
      'history',
    );
  }

  /**
   * Selects the commit with this SHA (a clicked parent, spec §15), reading
   * more history pages until it is loaded and expanding the merges hiding
   * it (spec §14); does nothing if the scope lacks it.
   */
  async selectSha(sha: string): Promise<void> {
    const generation = this.generation;
    const merges = this.rowOf(sha) < 0 ? await this.merges.hidingMerges(sha) : [];
    if (merges === null || generation !== this.generation) return;
    for (const merge of merges) {
      if (!(await this.loadUntil(merge)) || !(await this.merges.expand(merge))) return;
    }
    if (await this.loadUntil(sha)) await this.select(click(this.rowOf(sha)));
  }

  /** Reads history pages until commit `sha` is a row; false when it never comes. */
  private async loadUntil(sha: string): Promise<boolean> {
    const generation = this.generation;
    while (this.rowOf(sha) < 0) {
      if (this.historyComplete()) return false;
      await this.loadMore();
      if (generation !== this.generation) return false;
    }
    return true;
  }

  private rowOf(sha: string): number {
    return this.commits().findIndex((commit) => commit.sha === sha);
  }

  /**
   * Expands or collapses a merge (spec §14): its dot, or → / ← on its row.
   * Expanding reads its sides the first time; collapsing hides every merge
   * expanded inside it too, and selects it when the selection was inside.
   */
  async setMergeOpen(sha: string, open: boolean): Promise<void> {
    if (!open) return this.merges.collapse(sha);
    await this.merges.expand(sha);
  }

  /**
   * Changes the rows, the selection following its commits by SHA: rows
   * come and go above and below it. Set only when its rows moved, so the
   * list does not scroll to it again for nothing.
   */
  private changeRows(change: () => void): void {
    const before = this.commits();
    change();
    const selection = this.selection();
    const kept = keepBySha(selection, before, this.commits());
    const same =
      kept.anchor === selection.anchor &&
      kept.cursor === selection.cursor &&
      kept.rows.size === selection.rows.size &&
      [...kept.rows].every((row) => selection.rows.has(row));
    if (!same) this.selection.set(kept);
  }

  dismissToast(): void {
    this.toast.set(null);
  }

  private async loadPage(): Promise<void> {
    const generation = this.generation;
    const refresh = this.refreshes;
    try {
      const page = await this.commands.historyPage(this.scope(), this.order(), this.pages().length);
      if (generation !== this.generation || refresh !== this.refreshes) return;
      // A side commit a new page lists moves there from under its merge.
      this.changeRows(() => this.pages.update((pages) => [...pages, ...page]));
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
