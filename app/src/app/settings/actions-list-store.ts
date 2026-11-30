import { DestroyRef, Service, computed, effect, inject, signal } from '@angular/core';
import { Commands } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { ActionEditorStore } from '../editor/action-editor-store';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ViewSync } from '../refresh/view-sync';
import { actionGroups } from './actions-list';

/** The actions list dialog (spec §26): its filter and what picking a row does. */
@Service()
export class ActionsListStore {
  readonly hooks = inject(UiCommandHooks);
  readonly config = inject(ConfigStore);
  private readonly selection = inject(CurrentSelection);
  private readonly sync = inject(ViewSync);
  private readonly editor = inject(ActionEditorStore);
  readonly query = signal('');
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
      if (this.hooks.dialog() === 'actions') onCleanup(this.sync.hold());
    });
    // The Settings window's Open actions list (spec §27).
    const stop = inject(Commands).onShowActionsList(() => this.hooks.dialog.set('actions'));
    inject(DestroyRef).onDestroy(() => void stop.then((unlisten) => unlisten()));
  }

  /** Picking an action opens the action editor on it (spec §26, §33.1). */
  pick(id: string): void {
    this.editor.openEdit(id, this.selection.snapshot(), { fromList: true });
  }

  /** The list's New action button. */
  newAction(): void {
    this.editor.openNew(null, this.selection.snapshot(), { fromList: true });
  }
}
