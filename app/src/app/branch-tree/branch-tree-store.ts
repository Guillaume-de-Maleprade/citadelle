import { Service, computed, effect, inject, signal, untracked } from '@angular/core';

import {
  BranchTreeSnapshot,
  BranchTreeState,
  Commands,
  Stash,
  TreeRef,
  TreeWrite,
  Worktree,
} from '../commands/commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { PaneFocus } from '../keyboard/pane-focus';
import { MenuEntry, MenuStore } from '../menus/menu-store';
import { NO_CHANGES, touchesHistory } from '../refresh/repo-changes';
import { RepoViews } from '../refresh/repo-views';
import { ViewSync, deepEqual, traced } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { span } from '../runs/fuzzy';
import { RunStore } from '../runs/run-store';
import { BranchCheckout } from '../branch-checkout';
import { isRemoteHead, localName } from './branch-picker';
import { WorktreeStore, checkedOutElsewhere } from './worktree-store';
import { NewBranch } from './new-branch';
import { allFoldersOpen, toggleAllFolders } from './tree-folders';
import { TreeNode, TreeRow, buildTree, folderNodeId, refNodeId } from './tree-nodes';
import {
  EyeState,
  FolderEyeState,
  REF_PREFIX,
  VisibilityInput,
  eyeState,
  folderEye,
  toggleBranch,
  toggleFolder,
} from './branch-visibility';

export type { TreeNode, TreeRow } from './tree-nodes';

/** The tree's part of a tab's kept view. */
interface KeptTree {
  snapshot: BranchTreeSnapshot;
  state: BranchTreeState;
  query: string;
  expanded: Set<string>;
  active: string | null;
  selected: string | null;
}

const NO_SNAPSHOT: BranchTreeSnapshot = { refs: [], stashes: [], worktrees: [], main: null };
/** Built-ins that check the branch out: **Open worktree** replaces them when another worktree has it. */
const SWITCHES = ['builtin.switch-branch', 'builtin.switch-pull'];
/** Built-ins a remote row skips (§19.4). */
const LOCAL_ONLY = [
  ...SWITCHES,
  'builtin.rename-branch',
  'builtin.delete-branch',
  'builtin.force-delete-branch',
];

/** The ids of the Local folders holding branch `name`: `feat/ui/x` gives `feat`, `feat/ui`. */
function folderIds(name: string): string[] {
  const parts = name.split('/');
  return parts.slice(1).map((_, i) => folderNodeId('local', parts.slice(0, i + 1).join('/')));
}

/** A branch, tag, stash or worktree row: no children, it selects and checks out. */
const isLeaf = (node: TreeNode) => node.kind !== 'section' && node.kind !== 'folder';

/** Whole pixels, so the history list and its graph start on a pixel edge (#135). */
const treeWidth = (width: number) => Math.round(Math.max(180, Math.min(600, width)));

@Service()
export class BranchTreeStore {
  private readonly config = inject(ConfigStore);
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly current = inject(CurrentSelection);
  private readonly menus = inject(MenuStore);
  private readonly sync = inject(ViewSync);
  private readonly runs = inject(RunStore);
  private readonly paneFocus = inject(PaneFocus);
  readonly branchCheckout = inject(BranchCheckout);
  readonly worktrees = inject(WorktreeStore);
  readonly newBranch = inject(NewBranch);
  readonly snapshot = traced(
    'branchTree',
    signal<BranchTreeSnapshot>(NO_SNAPSHOT, { equal: deepEqual }),
  );
  /** Shared with the repo store, whose scope follows its pins and branch visibility rules. */
  readonly state = this.repos.treeState.value;
  readonly query = signal('');
  readonly expanded = signal(new Set<string>(['local', 'pinned']));
  readonly active = signal<string | null>(null);
  readonly selected = signal<string | null>(null);
  readonly writing = signal(false);
  readonly hasMenu = computed(() => this.menus.menu() !== null);
  readonly shown = computed(() => this.state().shown);
  readonly width = computed(() => this.state().width);
  readonly tree = computed(() => {
    const snapshot = this.snapshot();
    return buildTree(snapshot, this.state().pins, this.worktrees.nodes(snapshot.worktrees));
  });
  readonly rows = computed(() => {
    const query = this.query().toLowerCase();
    const matches = (node: TreeNode): boolean =>
      isLeaf(node)
        ? !query || span(query, (node.ref?.name ?? node.label).toLowerCase()) !== null
        : node.children.some(matches);
    const rows: TreeRow[] = [];
    const visit = (nodes: TreeNode[], depth: number, parent: string | null) => {
      for (const node of nodes) {
        if (query && !matches(node)) continue;
        rows.push({ node, depth, parent });
        if (query || this.expanded().has(node.id)) visit(node.children, depth + 1, node.id);
      }
    };
    visit(this.tree(), 0, null);
    return rows;
  });

  private generation = 0;

  constructor() {
    // Switching repo replaces the tree; a tab shown again gets its own back
    // (`docs/spec/tabs.md`).
    inject(RepoViews).register<KeptTree>('branch-tree', {
      save: () => ({
        snapshot: this.snapshot(),
        state: this.state(),
        query: this.query(),
        expanded: this.expanded(),
        active: this.active(),
        selected: this.selected(),
      }),
      restore: (kept) => {
        ++this.generation;
        this.snapshot.set(kept.snapshot);
        // Shown or hidden is window-wide unless each repo keeps its own.
        const shown = this.config.branchTreePerRepo() ? kept.state.shown : this.shown();
        this.state.set({ ...kept.state, shown });
        this.query.set(kept.query);
        this.expanded.set(kept.expanded);
        this.active.set(kept.active);
        this.selected.set(kept.selected);
      },
      reset: (root) => {
        ++this.generation;
        this.state.update((state) => ({ ...state, pins: [], visibilityRules: {} }));
        this.snapshot.set(NO_SNAPSHOT);
        this.selected.set(null);
        this.active.set(null);
        this.query.set('');
        this.expanded.set(new Set(['local', 'pinned']));
        if (root !== null) void this.load(root);
      },
    });
    this.sync.addView((changes) => (touchesHistory(changes) ? this.refresh() : undefined));
  }

  private async load(root: string): Promise<void> {
    const generation = this.generation;
    try {
      // Both reads are shared with the history's.
      const [snapshot, state] = await Promise.all([
        this.repos.treeScope.readTree(),
        this.repos.treeState.loaded(),
      ]);
      if (generation !== this.generation) return;
      this.snapshot.set(snapshot);
      this.state.set({ ...state, width: treeWidth(state.width) });
      const current = snapshot.refs.find((ref) => ref.current);
      if (current) {
        this.expanded.set(new Set(['local', 'pinned', ...folderIds(current.name)]));
        this.active.set(refNodeId('local', current.fullName));
      } else this.active.set('local');
    } catch (error) {
      if (generation === this.generation) this.repos.toast.set(String(error));
    }
  }

  async refresh(): Promise<void> {
    if (!this.repos.repo()) return;
    const generation = this.generation;
    const snapshot = await this.repos.treeScope.readTree();
    if (generation !== this.generation) return;
    this.snapshot.set(snapshot);
    const name = this.newBranch.takeCreated(this.repos.repo()?.root ?? null);
    const made = snapshot.refs.find((ref) => ref.kind === 'local' && ref.name === name);
    if (made) this.revealRef(made);
    else if (!this.rows().some((row) => row.node.id === this.active()))
      this.active.set(this.rows()[0]?.node.id ?? null);
    if (this.current.source() === 'branches' && this.current.value().kind === 'branch') {
      const selection = this.current.value();
      if (
        selection.kind === 'branch' &&
        !snapshot.refs.some((ref) => ref.name === selection.branch)
      )
        this.current.set({ kind: 'nothing' }, 'branches');
    }
  }

  /** Selects a new branch's row, opens its folders; the view scrolls to it. */
  private revealRef(ref: TreeRef): void {
    const id = refNodeId('local', ref.fullName);
    if (this.query() && !this.rows().some((row) => row.node.id === id)) this.query.set('');
    this.expanded.update((before) => new Set([...before, 'local', ...folderIds(ref.name)]));
    this.active.set(id);
    this.selected.set(id);
    this.current.set({ kind: 'branch', branch: ref.name }, 'branches');
  }

  setShown(shown: boolean): void {
    if (shown === this.shown()) return;
    this.state.update((state) => ({ ...state, shown }));
    this.save();
  }
  /** The title bar's toggle button and Ctrl+B. Focus stays put, except that
   * hiding the tree while focus is inside it hands focus to the history list. */
  toggleShown(): void {
    const wasShown = this.shown();
    const focus = this.paneFocus.returnTo ?? document.activeElement;
    this.setShown(!wasShown);
    if (wasShown && focus?.closest('app-branch-tree')) this.paneFocus.focus('history');
  }
  resize(width: number, save = false): void {
    this.state.update((state) => ({ ...state, width: treeWidth(width) }));
    if (save) this.save();
  }
  /** Pinning a hidden branch shows it; unpinning gives it back its choice. */
  togglePin(ref: TreeRef): void {
    this.state.update((state) => ({
      ...state,
      pins: state.pins.includes(ref.fullName)
        ? state.pins.filter((pin) => pin !== ref.fullName)
        : [...state.pins, ref.fullName],
    }));
    this.save();
    void this.repos.rescope(this.snapshot());
  }
  private save(): void {
    const root = this.repos.repo()?.root;
    if (root) this.repos.treeState.save(root);
  }
  private visibility(): VisibilityInput {
    return this.repos.treeState.visibilityOf(this.snapshot());
  }
  /** A branch, tag, folder or section row's eye (spec §19.2); `null` for the
   * Pinned, Stashes and Worktrees sections and their rows. */
  eye(node: TreeNode): EyeState | FolderEyeState | null {
    if (node.ref) return eyeState(node.ref, this.visibility());
    return node.refPrefix ? folderEye(node.refPrefix, this.visibility()) : null;
  }
  /** The eye's click and V: shows or hides the row's branch, or every branch
   * of its folder or section, and the history follows. */
  async toggleVisibility(node: TreeNode): Promise<void> {
    const input = this.visibility();
    const visibilityRules = node.ref
      ? toggleBranch(node.ref, input)
      : node.refPrefix
        ? toggleFolder(node.refPrefix, input)
        : input.visibilityRules;
    if (visibilityRules === input.visibilityRules) return;
    this.state.update((state) => ({ ...state, visibilityRules }));
    this.save();
    await this.repos.rescope(this.snapshot());
  }
  toggle(node: TreeNode): void {
    this.expanded.update((before) => {
      const next = new Set(before);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      return next;
    });
  }
  /** The section row button's state and click (§19.2). */
  allFoldersOpen = (section: TreeNode) => allFoldersOpen(section, this.expanded());
  toggleAllFolders = (section: TreeNode) =>
    this.expanded.update((before) => toggleAllFolders(section, before));
  setQuery(query: string): void {
    this.query.set(query);
    this.active.set(
      this.rows().find((row) => isLeaf(row.node))?.node.id ?? this.rows()[0]?.node.id ?? null,
    );
  }

  /** Bumped on every row click, so a click waiting on its eye drops behind a later one. */
  private clicks = 0;
  async select(node: TreeNode): Promise<void> {
    const click = ++this.clicks;
    this.active.set(node.id);
    if (node.kind === 'folder' || node.kind === 'section') {
      this.toggle(node);
      return;
    }
    this.selected.set(node.id);
    if (node.worktree) return;
    if (node.ref) {
      const ref = node.ref;
      this.current.set(
        ref.kind === 'tag'
          ? { kind: 'commits', shas: [ref.sha] }
          : { kind: 'branch', branch: ref.name },
        'branches',
      );
      // A hidden ref is turned on first, so its tip is in the history (§19.3).
      if (this.eye(node)?.state === 'off') await this.toggleVisibility(node);
      if (click !== this.clicks) return;
      await this.repos.showTip(ref.sha, false);
    } else if (node.stash) {
      this.current.set({ kind: 'commits', shas: [node.stash.sha] }, 'branches');
      await this.repos.showApart(node.stash.sha, false);
    }
  }

  async checkout(node: TreeNode): Promise<void> {
    if (node.ref) await this.checkoutRef(node.ref);
    else if (node.worktree && !node.worktree.missing) await this.worktrees.open(node.worktree);
  }

  /** The other worktree a local branch is checked out in, if any: its row's marker. */
  worktreeOf(ref: Pick<TreeRef, 'kind' | 'name'>): Worktree | null {
    return checkedOutElsewhere(this.snapshot().worktrees, ref);
  }

  /** The local branch of a remote branch's name without the remote, if there is one. */
  private localTwin(remote: string): TreeRef | null {
    const name = localName({ name: remote, remote: true });
    return this.snapshot().refs.find((r) => r.kind === 'local' && r.name === name) ?? null;
  }

  /** What double-clicking the ref's row does; also Switch to on a commit row (#135). */
  async checkoutRef(ref: Pick<TreeRef, 'kind' | 'name'>): Promise<void> {
    const elsewhere = this.worktreeOf(ref);
    if (elsewhere) return this.worktrees.open(elsewhere);
    if (this.branchCheckout.blocked() || this.writing()) return;
    if (ref.kind === 'local') await this.branchCheckout.checkout(ref.name);
    else await this.write(ref.kind === 'remote' ? 'checkoutRemote' : 'checkoutTag', ref.name);
  }

  /** Why a checkout can't start now, `null` when it can. */
  checkoutReason(): string | null {
    return this.writeReason(true);
  }

  private writeReason(checkout = false): string | null {
    if (this.writing()) return 'A branch tree write is running';
    if (this.runs.active()) return `${this.runs.active()!.label} is running`;
    if (checkout) return this.branchCheckout.busyReason();
    return null;
  }

  async write(action: TreeWrite, name: string): Promise<void> {
    const checkout = action === 'checkoutRemote' || action === 'checkoutTag';
    if (!this.repos.repo() || this.writeReason(checkout)) return;
    this.writing.set(true);
    const end = this.sync.suspend();
    const command = {
      checkoutRemote: `git switch --track ${name}`,
      checkoutTag: `git switch --detach refs/tags/${name}`,
      deleteTag: `git tag -d ${name}`,
      applyStash: `git stash apply ${name}`,
      popStash: `git stash pop ${name}`,
      dropStash: `git stash drop ${name}`,
    }[action];
    try {
      await this.commands.treeWrite(action, name);
      if (checkout) await this.repos.restartHistory();
    } catch (error) {
      this.runs.reportWriteFailure(
        'Branch tree',
        command,
        String(error),
        'The repo was refreshed from disk.',
      );
    } finally {
      this.writing.set(false);
      end({ ...NO_CHANGES, refs: true, index: true, workingTree: true });
    }
  }

  async menu(node: TreeNode, at: { x: number; y: number }): Promise<void> {
    this.active.set(node.id);
    const ref = node.ref;
    const entry = (label: string, action: TreeWrite, name: string, confirm = false): MenuEntry => ({
      label,
      run: () => void this.write(action, name),
      confirm,
      greyed: () => this.writeReason(action === 'checkoutRemote'),
    });
    if (ref && ref.kind !== 'tag') {
      const entries: MenuEntry[] = [];
      if (ref.kind === 'remote') entries.push(entry('Check out as…', 'checkoutRemote', ref.name));
      const elsewhere = this.worktreeOf(ref);
      // A remote branch with a local twin offers the twin's worktree, or none when it is here.
      const twin = ref.kind === 'remote' ? this.localTwin(ref.name) : null;
      const twinAt = twin ? this.worktreeOf(twin) : null;
      if (elsewhere ?? twinAt) {
        const at = (elsewhere ?? twinAt)!;
        entries.push({ label: 'Open worktree', run: () => void this.worktrees.open(at) });
      } else if (ref.kind === 'remote' ? !isRemoteHead(ref.name) && !twin?.current : !ref.current)
        entries.push({
          label: 'Check out in new worktree…',
          run: () => void this.worktrees.openCreate(ref),
          greyed: () => this.worktrees.busyReason(),
        });
      entries.push({
        label: this.state().pins.includes(ref.fullName) ? 'Unpin' : 'Pin',
        run: () => this.togglePin(ref),
      });
      await this.menus.open(at, 'branch', { kind: 'branch', branch: ref.name }, entries, {
        omitActions: ref.kind === 'remote' ? LOCAL_ONLY : elsewhere ? SWITCHES : [],
      });
    } else if (ref) {
      await this.menus.open(at, 'commit', { kind: 'commits', shas: [ref.sha] }, [
        entry('Delete tag', 'deleteTag', ref.name),
      ]);
    } else if (node.kind === 'folder' && node.refPrefix?.startsWith(REF_PREFIX.local)) {
      if (!this.newBranch.action()) return;
      // `refs/heads/feat/ui/` types `feat/ui/`.
      const entry = this.newBranch.folderEntry(node.refPrefix.slice(REF_PREFIX.local.length));
      await this.menus.open(at, 'branch', { kind: 'nothing' }, [entry], { uiOnly: true });
    } else if (node.worktree) {
      const entries = this.worktrees.menuEntries(node.worktree);
      await this.menus.open(at, 'commit', { kind: 'nothing' }, entries, { uiOnly: true });
    } else if (node.stash) {
      const stash = node.stash;
      await this.menus.open(
        at,
        'commit',
        { kind: 'commits', shas: [stash.sha] },
        [
          entry('Apply', 'applyStash', stash.name),
          entry('Pop', 'popStash', stash.name),
          entry('Drop', 'dropStash', stash.name, true),
        ],
        { uiOnly: true },
      );
    }
  }

  /** Pane-only keys. Arrows move focus; Space selects, Enter checks out. */
  key(key: string): boolean {
    const rows = this.rows();
    const index = Math.max(
      0,
      rows.findIndex((row) => row.node.id === this.active()),
    );
    const row = rows[index];
    if (key === 'Escape') {
      if (!this.query()) return false;
      this.setQuery('');
      return true;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      const next =
        key === 'Home'
          ? 0
          : key === 'End'
            ? rows.length - 1
            : Math.max(0, Math.min(rows.length - 1, index + (key === 'ArrowDown' ? 1 : -1)));
      this.active.set(rows[next]?.node.id ?? null);
      return true;
    }
    if (!row) return false;
    if (key === 'ArrowRight') {
      if (row.node.children.length && !this.expanded().has(row.node.id)) this.toggle(row.node);
      else if (row.node.children.length) this.active.set(rows[index + 1]?.node.id ?? row.node.id);
      return true;
    }
    if (key === 'ArrowLeft') {
      if (this.expanded().has(row.node.id)) this.toggle(row.node);
      else if (row.parent) this.active.set(row.parent);
      return true;
    }
    if (key === ' ') {
      void this.select(row.node);
      return true;
    }
    if (key === 'Enter') {
      if (isLeaf(row.node)) void this.checkout(row.node);
      else this.toggle(row.node);
      return true;
    }
    if (key === 'V') {
      void this.toggleVisibility(row.node);
      return true;
    }
    if (key === 'Backspace') {
      this.setQuery(this.query().slice(0, -1));
      return true;
    }
    if (key.length === 1) {
      this.setQuery(this.query() + key);
      return true;
    }
    return false;
  }
}
