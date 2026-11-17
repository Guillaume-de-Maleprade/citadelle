import { Service, computed, effect, inject, signal } from '@angular/core';
import { Commands } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { ActionEditorStore } from '../editor/action-editor-store';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ViewSync } from '../refresh/view-sync';
import { actionGroups } from './actions-list';

@Service()
export class SettingsDialogStore {
  readonly hooks = inject(UiCommandHooks);
  readonly config = inject(ConfigStore);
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

  constructor() {
    effect((onCleanup) => {
      if (this.hooks.dialog()) onCleanup(this.sync.hold());
    });
  }

  /** Picking an action opens the action editor on it (spec §26, §33.1). */
  pick(id: string): void {
    this.editor.openEdit(id, this.selection.snapshot(), { fromList: true });
  }

  /** The list's New action button. */
  newAction(): void {
    this.editor.openNew(null, this.selection.snapshot(), { fromList: true });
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
