import { Service, computed, effect, inject, signal, untracked } from '@angular/core';

import {
  BranchTreeSnapshot,
  Commands,
  Commit,
  HEAD_SCOPE,
  HISTORY_PAGE_SIZE,
  HeadState,
  HistoryOrder,
  HistoryScope,
  Repo,
  WorkingDirCounts,
} from './commands/commands';
import {
  HistorySelection,
  WORKING_DIR,
  click,
  keepBySha,
  sameRows,
  selectedShas,
} from './history-list/history-selection';
import { Layout, extendLayout } from './history-list/lane-layout';
import { KeptMerges, MergeStore } from './history-list/merge-store';
import { RowRange } from './history-list/row-window';
import { CommitDetailsLoader } from './history-list/commit-details';
import { readPages } from './history-list/history-pages';
import { markOpen, measureOpen } from './refresh/open-timing';
import { KeptHistory, NO_HISTORY } from './history-list/kept-history';
import { touchesHistory, touchesZones } from './refresh/repo-changes';
import { ConfigStore } from './config-store';
import { KeptView, RepoViews } from './refresh/repo-views';
import { ViewSync, deepEqual, traced } from './refresh/view-sync';
import { CurrentSelection } from './current-selection';
import { RecentRepos } from './switchers/recent-repos';
import { shownRefs } from './branch-tree/branch-visibility';
import { SavedTreeState } from './branch-tree/saved-tree-state';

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
  /** The open repo's current branch or detached commit; `null` until read. */
  readonly head = traced('head', signal<HeadState | null>(null, { equal: deepEqual }));
  /** What the history shows: HEAD and the refs the branch tree leaves shown (spec §14). */
  readonly scope = signal<HistoryScope>(HEAD_SCOPE, { equal: deepEqual });
  /**
   * With the graph on, topological along first parents only, every merge
   * collapsed (spec §14); git's default order, flat, with the graph off.
   */
  readonly order = computed<HistoryOrder>(() => (this.config.graph() ? 'firstParent' : 'default'));
  /** The scope's pages read so far, in `order` (newest first). */
  private readonly pages = traced('history', signal<Commit[]>([], { equal: deepEqual }));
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
    idle: async () => {
      let waited = false;
      while (this.loading) {
        waited = true;
        await this.loading;
      }
      return waited;
    },
  });
  /** The history list's rows (newest first): the pages, expanded merges' sides under them. */
  readonly commits = computed(() => this.merges.rows()?.commits ?? this.pages());
  /**
   * The graph's rows, one per row of `commits`, `null` with the graph off.
   * Lays out only from where the rows changed: a new page, an expanded or
   * collapsed merge. Lane 0 always follows HEAD's first-parent chain.
   */
  readonly graph = computed(() => {
    if (this.order() === 'default') return null;
    this.layout = extendLayout(this.layout, this.merges.rows()?.lanes ?? this.pages(), 'head');
    return this.layout.rows;
  });
  /** True once a page came back short: the scope has no more commits. */
  readonly historyComplete = signal(false);
  /** The counts on the working-directory row; `null` until read. */
  readonly counts = traced('counts', signal<WorkingDirCounts | null>(null, { equal: deepEqual }));
  readonly selection = signal<HistorySelection>(click(WORKING_DIR), { equal: deepEqual });
  readonly externalDetailsSha = signal<string | null>(null);
  /** The selected commits, oldest first (`${shas}`). */
  readonly selectedShas = computed(() => selectedShas(this.selection(), this.commits()));
  /** The selected commit's SHA when exactly one commit is selected. */
  readonly detailsSha = computed(() => {
    if (this.externalDetailsSha()) return this.externalDetailsSha();
    const shas = this.selectedShas();
    return shas.length === 1 && !this.selection().rows.has(WORKING_DIR) ? shas[0] : null;
  });
  /** The latest failure, shown as a toast. */
  readonly toast = signal<string | null>(null);
  readonly recent = new RecentRepos(this.commands, (message) => this.toast.set(message));
  /** The branch tree's saved state; its pins and visibility choices resolve the scope. */
  readonly treeState = new SavedTreeState(this.commands, (message) => this.toast.set(message));
  private readonly detailsLoader = new CommitDetailsLoader(
    this.commands,
    () => this.detailsSha(),
    (message) => this.toast.set(message),
  );
  /** The details of `detailsSha`, once read; `null` while loading. */
  readonly details = this.detailsLoader.details;

  /** The repo folder's name, for the title bar. */
  readonly repoName = computed(() => this.repo()?.root.split('/').filter(Boolean).at(-1) ?? null);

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
  /** The branch tree read in flight, shared by the history and the tree. */
  private treeRead: Promise<BranchTreeSnapshot> | null = null;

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
    await this.recent.load();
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
    markOpen();
    let repo: Repo;
    try {
      repo = await this.commands.openRepo(path);
    } catch (message) {
      this.toast.set(String(message));
      return false;
    }
    measureOpen('opened', false);
    // Once opened, the backend has switched repo: the window follows at once
    // (spec §11, switching replaces everything), even if a read below fails.
    this.repo.set(repo);
    this.sync.follow(repo.root);
    this.toast.set(null);
    this.views.switchTo(repo.root, kept);
    await this.firstRead;
    if (!kept) measureOpen('ready');
    await this.recent.load();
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
      details: this.detailsLoader.save(),
    };
  }

  private restoreHistory(kept: KeptHistory): void {
    this.generation++;
    this.loading = null;
    this.scopeRequest++;
    this.layout = null;
    this.scope.set(kept.scope);
    this.pages.set(kept.pages);
    if (kept.merges) this.merges.restore(kept.merges);
    else this.merges.reset();
    this.historyComplete.set(kept.complete);
    this.counts.set(kept.counts);
    this.head.set(kept.head);
    this.selection.set(kept.selection);
    this.externalDetailsSha.set(kept.externalDetailsSha);
    this.detailsLoader.restore(kept.details);
    this.publishSelection();
    this.firstRead = Promise.resolve();
  }

  /** Another repo (or none) shows with nothing kept: the history empties and `root` is read. */
  private resetHistory(root: string | null): void {
    this.restoreHistory(NO_HISTORY);
    if (root === null) return;
    void this.select(click(WORKING_DIR));
    const generation = this.generation;
    this.treeState.load(root, () => generation === this.generation);
    // The tree reports its own read failure; the history then shows HEAD alone.
    const scope = this.readScope().then((scope) => {
      if (generation === this.generation) this.scope.set(scope);
    });
    this.firstRead = Promise.all([
      scope.catch(() => undefined).then(() => this.loadMore(true)),
      this.refreshCounts(),
      this.refreshHead(),
    ]).then();
  }

  /** The branch tree; a read in flight is shared, so the tree and the history read it once. */
  readTree(): Promise<BranchTreeSnapshot> {
    if (!this.treeRead) {
      const read = this.commands.branchTree().finally(() => {
        if (this.treeRead === read) this.treeRead = null;
      });
      this.treeRead = read;
    }
    return this.treeRead;
  }

  /** The scope the branch tree resolves to now (spec §14). */
  private async readScope(): Promise<HistoryScope> {
    const [tree] = await Promise.all([this.readTree(), this.treeState.loaded()]);
    return this.scopeOf(tree);
  }

  /** The scope `tree` resolves to with the saved pins and visibility choices. */
  private scopeOf(tree: BranchTreeSnapshot): HistoryScope {
    const { pins, visibility } = this.treeState.value();
    return { tips: shownRefs({ ...tree, pins, choices: visibility }) };
  }

  /**
   * After a visibility choice or a pin: the history reads the scope `tree`
   * now resolves to, if it changed (spec §14).
   */
  rescope(tree: BranchTreeSnapshot): Promise<void> {
    if (deepEqual(this.scopeOf(tree), this.scope())) return Promise.resolve();
    return this.reporting(() => this.readHistory(tree));
  }

  /** Reads where HEAD points again; a failure shows as a toast. */
  refreshHead(): Promise<void> {
    return this.reporting(() => this.readHead());
  }

  private async readHead(): Promise<void> {
    if (!this.repo()) return;
    const generation = this.generation;
    const head = await this.commands.headState();
    if (generation === this.generation) this.head.set(head);
  }

  /** Loads the scope's next page (a repo opening's `first` one) unless loading or complete. */
  loadMore(first = false): Promise<void> {
    if (!this.repo() || this.historyComplete()) return Promise.resolve();
    if (!this.loading) {
      const loading = this.loadPage(first).finally(() => {
        if (this.loading === loading) this.loading = null;
      });
      this.loading = loading;
    }
    return this.loading;
  }

  /** Reloads the history and the working-directory counts; a failure shows as a toast. */
  refresh(): Promise<void> {
    return this.reporting(() => this.readHistory());
  }

  /**
   * Reads the history again from its first page, as many pages as were
   * loaded, and the working-directory counts. The selection follows its
   * commits by SHA (spec §23.4). Rejects when a read fails. With `tree`,
   * the scope resolves from it and the counts stay.
   */
  private async readHistory(tree?: BranchTreeSnapshot): Promise<void> {
    if (!this.repo()) return;
    const generation = this.generation;
    const refresh = ++this.refreshes;
    this.loading = null;
    const current = () => generation === this.generation && refresh === this.refreshes;
    const pages = Math.max(1, Math.ceil(this.pages().length / HISTORY_PAGE_SIZE));
    const [scope, counts] = await Promise.all([
      tree ? this.scopeOf(tree) : this.readScope(),
      tree ? this.counts() : this.commands.workingDirCounts(),
    ]);
    if (!current()) return;
    this.scope.set(scope);
    const history = await readPages(this.commands, scope, this.order(), pages);
    if (!current()) return;
    const before = this.commits();
    this.pages.set(history.commits);
    this.historyComplete.set(history.complete);
    this.counts.set(counts);
    this.selection.set(keepBySha(this.selection(), before, this.commits()));
    if (this.currentSelection.source() === 'history') this.publishSelection();
    this.merges.readAhead(true);
    await this.loadDetails();
  }

  /** The history list shows other rows: the merges near them are read ahead. */
  showRows(rows: RowRange): void {
    this.merges.showRows(rows);
  }

  /** Resolves once the shown merges' sides are read ahead, or the read ahead stopped. */
  sidesReadAhead(): Promise<void> {
    return this.merges.readAheadDone();
  }

  /** Selects these rows and reads the commit details when one commit is selected. */
  select(selection: HistorySelection, publish = true): Promise<void> {
    ++this.scopeRequest;
    this.externalDetailsSha.set(null);
    this.selection.set(selection);
    if (publish) this.publishSelection();
    return this.loadDetails();
  }

  /** After a checkout: the history from its top, the working directory selected. */
  async restartHistory(): Promise<void> {
    const request = ++this.scopeRequest;
    this.currentSelection.set({ kind: 'nothing' }, 'history');
    const scope = await this.readScope().catch(() => this.scope());
    if (request !== this.scopeRequest) return;
    this.refreshes++;
    this.loading = null;
    this.scope.set(scope);
    this.pages.set([]);
    this.merges.reset();
    this.historyComplete.set(false);
    this.externalDetailsSha.set(null);
    this.selection.set(click(WORKING_DIR));
    this.details.set(null);
    await this.loadMore();
  }

  /**
   * A clicked branch or tag's tip, which the scope shows (spec §19.3): reads
   * pages until it, or the outermost merge hiding it, is a row, expands
   * those merges outermost first and selects it. A tip the scope lacks
   * shows its details with no row selected.
   */
  async showTip(sha: string, publish = true): Promise<void> {
    const request = ++this.scopeRequest;
    const reached = await this.reach(sha, () => request === this.scopeRequest);
    if (request !== this.scopeRequest) return;
    if (reached) return this.select(click(this.rowOf(sha)), publish);
    await this.showApart(sha, publish);
  }

  /** Shows a commit's details with no row selected: a clicked stash, or a tip out of scope. */
  async showApart(sha: string, publish = true): Promise<void> {
    ++this.scopeRequest;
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
    if (await this.reach(sha, () => generation === this.generation)) {
      await this.select(click(this.rowOf(sha)));
    }
  }

  /**
   * Makes commit `sha` a row: reads pages until each merge hiding it is a
   * row and expands it, outermost first, then reads pages until the commit
   * is a row. False when the scope lacks it or `current` turns false.
   */
  private async reach(sha: string, current: () => boolean): Promise<boolean> {
    const merges = this.rowOf(sha) < 0 ? await this.merges.hidingMerges(sha) : [];
    if (merges === null || !current()) return false;
    for (const merge of merges) {
      if (!(await this.loadUntil(merge)) || !current()) return false;
      if (!(await this.merges.expand(merge)) || !current()) return false;
    }
    return (await this.loadUntil(sha)) && current();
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

  /** True once every merge the list shows is expanded (spec §14). */
  readonly allMergesExpanded = computed(() => this.merges.allExpanded());

  /**
   * The history header's button (spec §14): expands every loaded merge while
   * any is collapsed, else collapses them all. Merges loaded later start collapsed.
   */
  async toggleAllMerges(): Promise<void> {
    if (this.allMergesExpanded()) return this.merges.collapseEvery();
    await this.merges.expandEvery();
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
    if (!sameRows(kept, selection)) this.selection.set(kept);
  }

  dismissToast(): void {
    this.toast.set(null);
  }

  /**
   * Reads the next page. The `first` one shows quick (no file counts, maybe
   * provisional rows), then the exact page replaces it. If that read fails,
   * the quick page stays and paging stops until the next refresh.
   */
  private async loadPage(first: boolean): Promise<void> {
    const generation = this.generation;
    const refresh = this.refreshes;
    try {
      const page = await this.commands.historyPage(
        this.scope(),
        this.order(),
        this.pages().length,
        first,
      );
      if (generation !== this.generation || refresh !== this.refreshes) return;
      // A side commit a new page lists moves there from under its merge.
      this.changeRows(() => this.pages.update((pages) => [...pages, ...page]));
      if (page.length < HISTORY_PAGE_SIZE) this.historyComplete.set(true);
    } catch (message) {
      if (generation !== this.generation) return;
      // Stop paging: scrolling would only repeat the failure.
      this.historyComplete.set(true);
      this.toast.set(String(message));
      return;
    }
    // The first page reads ahead once its exact version shows.
    if (!first) return this.merges.readAhead();
    measureOpen('history');
    const exact = await this.commands.historyPage(this.scope(), this.order(), 0).catch(() => null);
    if (generation !== this.generation || refresh !== this.refreshes) return;
    // Without the exact page, a next page would not follow on: stop paging.
    if (!exact) return this.historyComplete.set(true);
    const selection = this.selection();
    this.changeRows(() => this.pages.set(exact));
    this.historyComplete.set(exact.length < HISTORY_PAGE_SIZE);
    this.merges.readAhead();
    if (this.selection() === selection) return;
    if (this.currentSelection.source() === 'history') this.publishSelection();
    await this.loadDetails();
  }

  private loadDetails(): Promise<void> {
    return this.detailsLoader.load();
  }

  /** Reads the working-directory row's counts again, after a change to the zones. */
  refreshCounts(): Promise<void> {
    return this.reporting(() => this.readCounts());
  }

  private async readCounts(): Promise<void> {
    const generation = this.generation;
    const counts = await this.commands.workingDirCounts();
    if (generation === this.generation) this.counts.set(counts);
  }

  /** Runs `read`; a failure shows as a toast unless the repo switched meanwhile. */
  private async reporting(read: () => Promise<void>): Promise<void> {
    const generation = this.generation;
    try {
      await read();
    } catch (message) {
      if (generation === this.generation) this.toast.set(String(message));
    }
  }
}
