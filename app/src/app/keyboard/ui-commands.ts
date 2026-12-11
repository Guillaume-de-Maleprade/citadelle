import { Service, computed, inject } from '@angular/core';
import { UiCommandHooks } from './ui-command-hooks';
import { CommitBoxStore } from '../commit-box/commit-box-store';
import { ConfigStore } from '../config-store';
import { LayoutStore } from '../layout-store';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { RepoSwitcherStore } from '../switchers/repo-switcher-store';
import { ZonesStore } from '../zones/zones-store';
import { PaneFocus } from './pane-focus';
import { OperationStore } from '../operation/operation-store';
import { continueLabel, stepLabel } from '../operation/operation-text';
import { ActionEditorStore } from '../editor/action-editor-store';
import { CurrentSelection } from '../current-selection';
import { BranchTreeStore } from '../branch-tree/branch-tree-store';
import { SnippetsStore } from '../snippets/snippets-store';
import { Commands } from '../commands/commands';
import { DiffCollapse } from '../diff/collapse';
import { TabStore } from '../tabs/tab-store';
import { UpdateStore } from '../updates/update-store';

export interface UiCommand {
  id: string;
  label: string;
  description: string | null;
  shortcut: string | null;
  greyed: string | null;
  run: () => void | Promise<void>;
}

/** All UI command entry points. #57 consumes `dialog` and closes it with
 * closeDialog(). #56 supplies live Continue/Abort/Skip descriptors (including
 * their greying and confirmation callbacks) through operationCommands. */
@Service()
export class UiCommands {
  private readonly hooks = inject(UiCommandHooks);
  private readonly repos = inject(RepoStore);
  private readonly config = inject(ConfigStore);
  private readonly runs = inject(RunStore);
  private readonly zones = inject(ZonesStore);
  private readonly box = inject(CommitBoxStore);
  private readonly layout = inject(LayoutStore);
  private readonly sync = inject(ViewSync);
  private readonly recent = inject(RepoSwitcherStore);
  private readonly focus = inject(PaneFocus);
  private readonly operations = inject(OperationStore);
  private readonly editor = inject(ActionEditorStore);
  private readonly selection = inject(CurrentSelection);
  private readonly tree = inject(BranchTreeStore);
  private readonly snippets = inject(SnippetsStore);
  private readonly collapse = inject(DiffCollapse);
  private readonly tabs = inject(TabStore);
  private readonly commands = inject(Commands);
  private readonly updates = inject(UpdateStore);

  readonly dialog = this.hooks.dialog;
  readonly operationCommands = this.hooks.operationCommands;
  closeDialog(): void {
    this.hooks.closeDialog();
  }

  readonly entries = computed((): UiCommand[] => {
    const noRepo = this.repos.repo() ? null : 'No repo is open';
    const running = this.runs.active();
    const busy = running ? `${running.label} is running` : noRepo;
    const entry = (
      id: string,
      label: string,
      shortcut: string | null,
      run: UiCommand['run'],
      greyed: string | null = null,
    ): UiCommand => ({ id, label, shortcut, run, greyed, description: null });
    const op = this.operations.operation();
    const contributed = this.operationCommands();
    const operationEntries = op
      ? (['continue', 'abort', ...(op.canSkip ? (['skip'] as const) : [])] as const)
          .map((step) =>
            entry(
              `operation.${step}`,
              step === 'skip'
                ? `Skip ${continueLabel(op.kind).slice('Continue '.length)}`
                : stepLabel(op.kind, step),
              null,
              () => this.operations.request(step),
              noRepo ??
                (step === 'continue'
                  ? this.operations.continueReason()
                  : this.operations.stepReason()),
            ),
          )
          .filter((command) => !contributed.some((other) => other.id === command.id))
      : [];
    return [
      entry('refresh', 'Refresh', 'f5', () => this.sync.refreshAll()),
      entry(
        'switch-branch',
        'Switch branch',
        'ctrl+shift+b',
        () => this.hooks.showBranches(),
        noRepo,
      ),
      entry('switch-repo', 'Open repo in new tab', 'ctrl+o', () => this.recent.show()),
      entry('new-tab', 'New tab', 'ctrl+t', () => this.tabs.newTab()),
      entry('close-tab', 'Close tab', 'ctrl+w', () => this.tabs.close(this.tabs.row().shown)),
      entry('next-tab', 'Next tab', 'ctrl+tab', () => this.tabs.step(1)),
      entry('previous-tab', 'Previous tab', 'ctrl+shift+tab', () => this.tabs.step(-1)),
      ...this.groupEntries(),
      entry(
        'create-worktree',
        'Create worktree…',
        null,
        () => this.tree.worktrees.openCreate(),
        this.tree.worktrees.busyReason(),
      ),
      entry(
        'remove-worktree',
        'Remove worktree…',
        null,
        () => this.hooks.showWorktrees(),
        this.tree.worktrees.busyReason(),
      ),
      entry('actions-list', 'Open actions list', 'ctrl+shift+a', () => this.dialog.set('actions')),
      entry('new-action', 'New action', null, () =>
        this.editor.openNew(null, this.selection.snapshot()),
      ),
      entry('run-log', 'Open Run log', null, () => this.runs.openLog()),
      entry('settings', 'Open settings', 'ctrl+,', () => this.commands.openSettingsWindow()),
      entry(
        'snippets-suspend',
        `${this.snippets.suspended() ? 'Resume' : 'Suspend'} CSS snippets`,
        null,
        () => this.snippets.setSuspended(!this.snippets.suspended()),
      ),
      entry('open-log-folder', 'Open log folder', null, () => this.commands.openLogFolder()),
      entry('check-updates', 'Check for updates', null, () => this.updates.check()),
      entry('inspect', 'Inspect interface (developer tools)', null, () => this.snippets.inspect()),
      entry('ai', `Turn AI actions ${this.config.aiActions() ? 'off' : 'on'}`, null, () =>
        this.config.toggleAiActions(),
      ),
      entry(
        'stage-all',
        'Stage all',
        null,
        async () => {
          await this.zones.stageAll();
        },
        busy ?? (this.repos.counts()?.unstaged ? null : 'Nothing to stage'),
      ),
      entry(
        'unstage-all',
        'Unstage all',
        null,
        async () => {
          await this.zones.unstageAll();
        },
        busy ?? (this.repos.counts()?.staged ? null : 'Nothing staged'),
      ),
      entry(
        'commit',
        'Commit',
        'ctrl+enter',
        () => this.box.commit(),
        noRepo ?? this.box.commitReason(),
      ),
      entry('diff-view', 'Toggle diff view', null, () => this.layout.toggleDiffView()),
      entry('wrap-lines', 'Toggle line wrap', null, () => this.layout.toggleWrapLines()),
      entry('collapse-all-diffs', 'Collapse all diffs', null, () => this.setAllCollapsed(true)),
      entry('expand-all-diffs', 'Expand all diffs', null, () => this.setAllCollapsed(false)),
      entry(
        'toggle-branch-tree',
        'Toggle branch tree',
        'ctrl+b',
        () => this.tree.toggleShown(),
        noRepo,
      ),
      entry(
        'focus-branches',
        'Focus branch tree',
        'ctrl+1',
        () => this.focus.focus('branches'),
        noRepo,
      ),
      entry('focus-history', 'Focus history', 'ctrl+2', () => this.focus.focus('history'), noRepo),
      entry('focus-details', 'Focus details', 'ctrl+3', () => this.focus.focus('details'), noRepo),
      entry('focus-commit', 'Focus commit box', 'ctrl+4', () => this.focus.focus('commit'), noRepo),
      ...operationEntries,
      ...contributed,
    ];
  });

  /**
   * The group commands (`docs/spec/tabs.md`): collapse the shown tab's
   * group, expand each collapsed group, close any group.
   */
  private groupEntries(): UiCommand[] {
    const row = this.tabs.row();
    const shown = row.groups.find((group) => group.id === this.tabs.shown()?.group);
    const name = (group: { name: string }) => (group.name ? ` "${group.name}"` : '');
    const entry = (id: string, label: string, run: UiCommand['run']): UiCommand => ({
      id,
      label,
      run,
      shortcut: null,
      greyed: null,
      description: null,
    });
    return [
      ...(shown
        ? [
            entry('collapse-group', `Collapse group${name(shown)}`, () =>
              this.tabs.setCollapsed(shown.id, true),
            ),
          ]
        : []),
      ...row.groups
        .filter((group) => group.collapsed)
        .map((group) =>
          entry(`expand-group.${group.id}`, `Expand group${name(group)}`, () =>
            this.tabs.setCollapsed(group.id, false),
          ),
        ),
      ...row.groups.map((group) =>
        entry(`close-group.${group.id}`, `Close group${name(group)}`, () =>
          this.tabs.closeGroup(group.id),
        ),
      ),
    ];
  }

  /** The files collapse all acts on: the commit details' when that pane has
   * focus, else the changes pane's (spec §21). */
  /** Collapse all / Expand all on the focused pane: commit details, else the changes pane. */
  private setAllCollapsed(collapsed: boolean): void {
    const focus = this.focus.returnTo ?? document.activeElement;
    if (focus?.closest('app-commit-details'))
      this.collapse.setAll(this.repos.details()?.files ?? [], collapsed);
    else this.zones.setAllCollapsed(collapsed);
  }

  async run(id: string): Promise<void> {
    const entry = this.entries().find((entry) => entry.id === id);
    if (entry && entry.greyed === null) await entry.run();
  }
}
