import { Service, inject } from '@angular/core';
import { Commands } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { MenuStore } from '../menus/menu-store';
import { PaletteStore } from '../palette/palette-store';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';
import { BranchSwitcherStore } from '../switchers/branch-switcher-store';
import { RepoSwitcherStore } from '../switchers/repo-switcher-store';
import { TrustStore } from '../trust/trust-store';
import { ActionEditorStore } from '../editor/action-editor-store';
import { isTextField, matchesShortcut, reservedCommand } from './keymap';
import { UiCommands } from './ui-commands';

/** The shell's single global keyboard dispatcher. Pane handlers keep their
 * unmodified keys; reserved keys always run before action shortcuts. */
@Service()
export class KeyboardStore {
  private readonly commands = inject(Commands);
  private readonly config = inject(ConfigStore);
  private readonly selection = inject(CurrentSelection);
  private readonly repos = inject(RepoStore);
  private readonly palette = inject(PaletteStore);
  private readonly ui = inject(UiCommands);
  private readonly starter = inject(ActionStarter);
  private readonly menus = inject(MenuStore);
  private readonly runs = inject(RunStore);
  private readonly branches = inject(BranchSwitcherStore);
  private readonly recent = inject(RepoSwitcherStore);
  private readonly trust = inject(TrustStore);
  private readonly editor = inject(ActionEditorStore);

  async handle(event: KeyboardEvent): Promise<void> {
    if (event.key === 'Escape') this.runs.disarmCancel();
    if (event.defaultPrevented || event.isComposing) return;
    const reserved = reservedCommand(event);
    if (reserved) {
      event.preventDefault();
      if (reserved === 'escape') {
        this.escape();
        return;
      }
      // A modal owns its text and selection. Refresh remains available.
      if (
        (this.starter.dialog() ||
          this.ui.dialog() ||
          this.trust.review() ||
          this.editor.isOpen()) &&
        reserved !== 'refresh'
      )
        return;
      if (reserved === 'commit') {
        if (event.target instanceof Element && event.target.closest('app-commit-box'))
          await this.ui.run('commit');
        return;
      }
      if (reserved === 'palette') {
        this.menus.close();
        if (this.palette.isOpen()) this.palette.close();
        else await this.palette.show();
        return;
      }
      this.palette.close();
      this.menus.close();
      if (reserved === 'switch-branch' && this.branches.isOpen()) {
        this.branches.close();
        return;
      }
      if (reserved === 'switch-repo' && this.recent.isOpen()) {
        this.recent.close();
        return;
      }
      this.branches.close();
      this.recent.close();
      await this.ui.run(reserved);
      return;
    }
    if (event.repeat || this.overlayOpen()) return;
    const action = this.config
      .actions()
      .find(
        (action) =>
          action.enabled &&
          !action.untrusted &&
          (!action.ai || this.config.aiActions()) &&
          action.shortcut &&
          matchesShortcut(action.shortcut, event),
      );
    if (!action) return;
    // Config only accepts Ctrl/Alt combinations or function keys. Keep this
    // guard at the event boundary for plain-letter pane keys as well.
    if (!event.ctrlKey && !event.altKey && !/^F\d+$/.test(event.key) && isTextField(event.target))
      return;
    event.preventDefault();
    const selection = this.selection.snapshot();
    const root = this.repos.repo()?.root;
    try {
      const actions = await this.commands.placeActions(null, selection);
      if (root !== this.repos.repo()?.root || this.overlayOpen()) return;
      const placed = actions.find(
        (candidate) =>
          candidate.id === action.id &&
          candidate.shortcut &&
          matchesShortcut(candidate.shortcut, event),
      );
      if (placed) await this.starter.request(null, placed, selection);
    } catch (error) {
      this.repos.toast.set(String(error));
    }
  }

  private overlayOpen(): boolean {
    return (
      this.palette.isOpen() ||
      !!this.starter.dialog() ||
      !!this.ui.dialog() ||
      !!this.trust.review() ||
      this.editor.isOpen() ||
      this.branches.isOpen() ||
      this.recent.isOpen() ||
      this.runs.logOpen() ||
      !!this.menus.menu()
    );
  }
  private escape(): void {
    this.runs.disarmCancel();
    if (this.trust.review()) return this.trust.cancel();
    if (this.menus.menu()) return this.menus.close();
    if (this.palette.isOpen()) return this.palette.close();
    if (this.branches.isOpen()) return this.branches.close();
    if (this.recent.isOpen()) return this.recent.close();
    if (this.starter.dialog()) return this.starter.cancel();
    if (this.editor.isOpen()) return this.editor.cancel();
    if (this.ui.dialog()) return this.ui.closeDialog();
    this.runs.closeLog();
  }
}
