import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';

import {
  BranchTreeSnapshot,
  BranchTreeState,
  Commands,
  Stash,
  TreeRef,
  TreeWrite,
} from '../commands/commands';
import { CurrentSelection } from '../current-selection';
import { PaneFocus } from '../keyboard/pane-focus';
import { MenuEntry, MenuStore } from '../menus/menu-store';
import { NO_CHANGES, touchesHistory } from '../refresh/repo-changes';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { span } from '../runs/fuzzy';
import { RunStore } from '../runs/run-store';
import { BranchSwitcherStore } from '../switchers/branch-switcher-store';

export interface TreeNode {
  id: string;
  label: string;
  kind: 'section' | 'folder' | 'ref' | 'stash';
  children: TreeNode[];
  ref?: TreeRef;
  stash?: Stash;
  count: number;
}
export interface TreeRow {
  node: TreeNode;
  depth: number;
  parent: string | null;
}

const DEFAULT_STATE: BranchTreeState = { pinned: false, width: 260, pins: [] };
const LOCAL_ONLY = ['switch-branch', 'rename-branch', 'delete-branch', 'force-delete-branch'].map(
  (id) => `builtin.${id}`,
);

/** Branches precede folders at every level; each group is alphabetic. */
function group(refs: TreeRef[], prefix: string, path = ''): TreeNode[] {
  const leaves: TreeNode[] = [];
  const folders = new Map<string, TreeRef[]>();
  for (const ref of refs) {
    const relative = ref.name.slice(path.length);
    const slash = relative.indexOf('/');
    if (slash < 0)
      leaves.push({
        id: `${prefix}/${ref.fullName}`,
        label: relative,
        kind: 'ref',
        ref,
        children: [],
        count: 0,
      });
    else {
      const folder = relative.slice(0, slash);
      folders.set(folder, [...(folders.get(folder) ?? []), ref]);
    }
  }
  leaves.sort((a, b) => a.label.localeCompare(b.label));
  return [
    ...leaves,
    ...[...folders]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, refs]): TreeNode => ({
        id: `${prefix}/folder/${path}${label}`,
        label,
        kind: 'folder',
        count: refs.length,
        children: group(refs, prefix, `${path}${label}/`),
      })),
  ];
}

@Service()
export class BranchTreeStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly current = inject(CurrentSelection);
  private readonly menus = inject(MenuStore);
  private readonly sync = inject(ViewSync);
  private readonly runs = inject(RunStore);
  private readonly paneFocus = inject(PaneFocus);
  readonly branches = inject(BranchSwitcherStore);
  readonly snapshot = signal<BranchTreeSnapshot>({ refs: [], stashes: [] });
  readonly state = signal<BranchTreeState>(DEFAULT_STATE);
  readonly open = signal(false);
  private readonly pointerInside = signal(false);
  readonly query = signal('');
  readonly expanded = signal(new Set<string>(['local', 'pinned']));
  readonly active = signal<string | null>(null);
  readonly selected = signal<string | null>(null);
  readonly writing = signal(false);
  readonly hasMenu = computed(() => this.menus.menu() !== null);
  readonly pinned = computed(() => this.state().pinned);
  readonly width = computed(() => this.state().width);
  readonly visible = computed(() => this.pinned() || this.open());
  readonly tree = computed(() => {
    const snapshot = this.snapshot();
    const refs = snapshot.refs;
    const sections: TreeNode[] = [];
    const section = (id: string, label: string, children: TreeNode[], count: number): TreeNode => ({
      id,
      label,
      kind: 'section',
      children,
      count,
    });
    const pins = refs.filter(
      (ref) => this.state().pins.includes(ref.fullName) && ref.kind !== 'tag',
    );
    if (pins.length) sections.push(section('pinned', 'Pinned', group(pins, 'pinned'), pins.length));
    for (const [kind, id, label] of [
      ['local', 'local', 'Local'],
      ['remote', 'remotes', 'Remotes'],
      ['tag', 'tags', 'Tags'],
    ] as const) {
      const matching = refs.filter((ref) => ref.kind === kind);
      sections.push(section(id, label, group(matching, id), matching.length));
    }
    sections.push(
      section(
        'stashes',
        'Stashes',
        snapshot.stashes.map((stash) => ({
          id: `stashes/${stash.name}`,
          label: `${stash.name}: ${stash.subject}`,
          kind: 'stash',
          children: [],
          stash,
          count: 0,
        })),
        snapshot.stashes.length,
      ),
    );
    return sections;
  });
  readonly rows = computed(() => {
    const query = this.query().toLowerCase();
    const matches = (node: TreeNode): boolean =>
      node.kind === 'ref' || node.kind === 'stash'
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
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private saves: Promise<void> = Promise.resolve();

  constructor() {
    effect(() => {
      const menu = this.menus.menu();
      const inside = this.pointerInside();
      untracked(() => {
        if (!menu && !inside && this.open() && !this.pinned()) this.leavePointer();
      });
    });
    effect(() => {
      const repo = this.repos.repo();
      untracked(() => {
        ++this.generation;
        this.cancelTimers();
        this.state.update((state) => ({ ...state, pins: [] }));
        this.snapshot.set({ refs: [], stashes: [] });
        this.selected.set(null);
        this.active.set(null);
        this.query.set('');
        this.expanded.set(new Set(['local', 'pinned']));
        this.open.set(false);
        if (repo) void this.load(repo.root);
      });
    });
    this.sync.addView((changes) => (touchesHistory(changes) ? this.refresh() : undefined));
    inject(DestroyRef).onDestroy(() => this.cancelTimers());
  }

  private async load(root: string): Promise<void> {
    const generation = this.generation;
    try {
      await this.saves;
      const [snapshot, state] = await Promise.all([
        this.commands.branchTree(),
        this.commands.loadBranchTreeState(root),
      ]);
      if (generation !== this.generation) return;
      this.snapshot.set(snapshot);
      this.state.set({ ...state, width: Math.max(180, Math.min(600, state.width)) });
      const current = snapshot.refs.find((ref) => ref.current);
      if (current) {
        const parts = current.name.split('/');
        const expanded = new Set(['local', 'pinned']);
        for (let i = 1; i < parts.length; i++)
          expanded.add(`local/folder/${parts.slice(0, i).join('/')}`);
        this.expanded.set(expanded);
        this.active.set(`local/${current.fullName}`);
      } else this.active.set('local');
    } catch (error) {
      if (generation === this.generation) this.repos.toast.set(String(error));
    }
  }

  async refresh(): Promise<void> {
    if (!this.repos.repo()) return;
    const generation = this.generation;
    const snapshot = await this.commands.branchTree();
    if (generation !== this.generation) return;
    this.snapshot.set(snapshot);
    if (!this.rows().some((row) => row.node.id === this.active()))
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

  enterPointer(): void {
    this.pointerInside.set(true);
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    if (!this.visible() && this.hoverTimer === null)
      this.hoverTimer = setTimeout(() => {
        this.open.set(true);
        this.hoverTimer = null;
      }, 400);
  }
  leavePointer(): void {
    this.pointerInside.set(false);
    if (this.hoverTimer !== null) clearTimeout(this.hoverTimer);
    this.hoverTimer = null;
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    if (!this.pinned())
      this.closeTimer = setTimeout(() => {
        this.closeTimer = null;
        if (!this.menus.menu()) this.open.set(false);
      }, 300);
  }
  show(): void {
    this.cancelTimers();
    this.open.set(true);
  }
  close(): void {
    this.cancelTimers();
    this.open.set(false);
  }
  setPinned(pinned: boolean): void {
    this.cancelTimers();
    this.state.update((state) => ({ ...state, pinned }));
    this.open.set(false);
    this.save();
  }
  /** The rail/header toggle button and Ctrl+B: pin as a column or send it back
   * to the rail. Focus stays put, except that unpinning from inside the tree
   * hands it to the history list. */
  togglePinned(): void {
    const wasPinned = this.pinned();
    const focus = this.paneFocus.returnTo ?? document.activeElement;
    this.setPinned(!wasPinned);
    if (wasPinned && focus?.closest('app-branch-tree')) this.paneFocus.focus('history');
  }
  resize(width: number, save = false): void {
    this.state.update((state) => ({ ...state, width: Math.max(180, Math.min(600, width)) }));
    if (save) this.save();
  }
  togglePin(ref: TreeRef): void {
    this.state.update((state) => ({
      ...state,
      pins: state.pins.includes(ref.fullName)
        ? state.pins.filter((pin) => pin !== ref.fullName)
        : [...state.pins, ref.fullName],
    }));
    this.save();
  }
  private save(): void {
    const root = this.repos.repo()?.root;
    if (!root) return;
    const value = structuredClone(this.state());
    this.saves = this.saves
      .then(() => this.commands.saveBranchTreeState(root, value))
      .catch((error) => this.repos.toast.set(String(error)));
  }
  private cancelTimers(): void {
    if (this.hoverTimer !== null) clearTimeout(this.hoverTimer);
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.hoverTimer = this.closeTimer = null;
  }
  toggle(node: TreeNode): void {
    this.expanded.update((before) => {
      const next = new Set(before);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      return next;
    });
  }
  setQuery(query: string): void {
    this.query.set(query);
    this.active.set(
      this.rows().find((row) => row.node.ref || row.node.stash)?.node.id ??
        this.rows()[0]?.node.id ??
        null,
    );
  }

  async select(node: TreeNode): Promise<void> {
    this.active.set(node.id);
    if (node.kind === 'folder' || node.kind === 'section') {
      this.toggle(node);
      return;
    }
    this.selected.set(node.id);
    if (node.ref && node.ref.kind !== 'tag') {
      const ref = node.ref;
      this.current.set({ kind: 'branch', branch: ref.name }, 'branches');
      await this.repos.viewBranch(ref.fullName, ref.sha);
    } else {
      const sha = node.ref?.sha ?? node.stash?.sha;
      if (sha) {
        this.current.set({ kind: 'commits', shas: [sha] }, 'branches');
        await this.repos.showCommit(sha, false);
      }
    }
  }

  async checkout(node: TreeNode): Promise<void> {
    if (!node.ref || this.branches.checkoutBlocked() || this.writing()) return;
    const ref = node.ref;
    if (ref.kind === 'local') await this.branches.checkout(ref.name);
    else await this.write(ref.kind === 'remote' ? 'checkoutRemote' : 'checkoutTag', ref.name);
  }

  private writeReason(checkout = false): string | null {
    if (this.writing()) return 'A branch tree write is running';
    if (this.runs.active()) return `${this.runs.active()!.label} is running`;
    if (checkout && this.branches.checkoutBlocked())
      return this.branches.lockReason() ?? 'Checkout is busy';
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
      if (checkout) await this.repos.returnToHead();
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
      entries.push({
        label: this.state().pins.includes(ref.fullName) ? 'Unpin' : 'Pin',
        run: () => this.togglePin(ref),
      });
      await this.menus.open(at, 'branch', { kind: 'branch', branch: ref.name }, entries, {
        omitActions: ref.kind === 'remote' ? LOCAL_ONLY : [],
      });
    } else if (ref) {
      await this.menus.open(at, 'commit', { kind: 'commits', shas: [ref.sha] }, [
        entry('Delete tag', 'deleteTag', ref.name),
      ]);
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
      if (this.query()) this.setQuery('');
      else this.close();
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
      if (row.node.ref || row.node.stash) void this.checkout(row.node);
      else this.toggle(row.node);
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
