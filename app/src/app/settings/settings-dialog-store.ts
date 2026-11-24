import { Service, computed, effect, inject, signal } from '@angular/core';
import { CommandLineState, Commands, SnippetEntry } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { LayoutStore } from '../layout-store';
import { CurrentSelection } from '../current-selection';
import { ActionEditorStore } from '../editor/action-editor-store';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ViewSync } from '../refresh/view-sync';
import { SnippetsStore } from '../snippets/snippets-store';
import { actionGroups } from './actions-list';

@Service()
export class SettingsDialogStore {
  readonly hooks = inject(UiCommandHooks);
  readonly config = inject(ConfigStore);
  /** The Layout section: app state, not config (spec §27). */
  readonly layout = inject(LayoutStore);
  /** The CSS snippets section. */
  readonly snippets = inject(SnippetsStore);
  private readonly commands = inject(Commands);
  private readonly selection = inject(CurrentSelection);
  private readonly sync = inject(ViewSync);
  private readonly editor = inject(ActionEditorStore);
  readonly query = signal('');
  readonly error = signal<string | null>(null);
  readonly groups = computed(() =>
    actionGroups(
      this.config.actions(),
      this.query(),
      this.config.aiActions(),
      this.config.unreviewed(),
    ),
  );

  /** The Command line section (spec §28.3), read each time Settings opens. */
  readonly commandLine = signal<CommandLineState | null>(null);

  constructor() {
    effect((onCleanup) => {
      if (this.hooks.dialog()) onCleanup(this.sync.hold());
    });
    effect(() => {
      if (this.hooks.dialog() === 'settings') void this.readCommandLine();
    });
  }

  /** Add to PATH (`true`) or Remove from PATH. */
  setOnPath(on: boolean): Promise<void> {
    return this.writeCommandLine(() => this.commands.setOnPath(on));
  }

  /** Also add `cit` (`true`), or remove it. */
  setCitAlias(on: boolean): Promise<void> {
    return this.writeCommandLine(() => this.commands.setCitAlias(on));
  }

  private async readCommandLine(): Promise<void> {
    try {
      this.commandLine.set(await this.commands.commandLineState());
    } catch (error) {
      this.error.set(String(error));
    }
  }

  private async writeCommandLine(write: () => Promise<CommandLineState>): Promise<void> {
    this.error.set(null);
    try {
      this.commandLine.set(await write());
    } catch (error) {
      this.error.set(String(error));
    }
  }

  /** A snippet's switch: enables or disables it. */
  toggleSnippet(snippet: SnippetEntry): Promise<void> {
    return this.snippets.setEnabled(snippet.name, !snippet.enabled);
  }

  /** A dragged snippet row dropped at `to`: the new precedence order. */
  dropSnippet(from: number, to: number): Promise<void> {
    return this.snippets.move(from, to);
  }

  /** The Suspend all snippets switch. */
  toggleSuspended(): Promise<void> {
    return this.snippets.setSuspended(!this.snippets.suspended());
  }

  /** Picking an action opens the action editor on it (spec §26, §33.1). */
  pick(id: string): void {
    this.editor.openEdit(id, this.selection.snapshot(), { fromList: true });
  }

  /** The list's New action button. */
  newAction(): void {
    this.editor.openNew(null, this.selection.snapshot(), { fromList: true });
  }

  /** Settings' Licenses link (§27): the third-party notices file. */
  async openLicenses(): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.openLicenses();
    } catch (error) {
      this.error.set(String(error));
    }
  }

  async openFile(id: string | null): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.openConfigFile(id);
    } catch (error) {
      this.error.set(String(error));
    }
  }
}
