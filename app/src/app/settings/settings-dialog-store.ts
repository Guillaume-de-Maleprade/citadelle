import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { Commands, PlacedAction } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { CurrentSelection } from '../current-selection';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ViewSync } from '../refresh/view-sync';
import { actionFields, actionGroups, actionMarks } from './actions-list';

@Service()
export class SettingsDialogStore {
  readonly hooks = inject(UiCommandHooks);
  readonly config = inject(ConfigStore);
  private readonly commands = inject(Commands);
  private readonly selection = inject(CurrentSelection);
  private readonly sync = inject(ViewSync);
  private request = 0;
  readonly query = signal('');
  readonly selectedId = signal<string | null>(null);
  readonly detail = signal<PlacedAction | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);
  readonly groups = computed(() =>
    actionGroups(
      this.config.actions(),
      this.query(),
      this.config.aiActions(),
      this.config.unreviewed(),
    ),
  );
  readonly fields = computed(() => (this.detail() ? actionFields(this.detail()!) : []));
  readonly marks = computed(() =>
    this.detail()
      ? actionMarks(
          this.detail()!,
          this.config.aiActions(),
          this.config.unreviewed().has(this.detail()!.id),
        )
      : [],
  );
  readonly hasFile = computed(() => this.detail()?.entryLine != null);

  constructor() {
    effect((onCleanup) => {
      if (this.hooks.dialog()) onCleanup(this.sync.hold());
    });
    effect(() => {
      const dialog = this.hooks.dialog();
      const id = this.selectedId();
      const action = this.config.actions().find((action) => action.id === id);
      const selection = this.selection.value();
      const request = ++this.request;
      this.detail.set(null);
      this.error.set(null);
      this.loading.set(false);
      if (dialog !== 'actions') {
        this.selectedId.set(null);
        this.query.set('');
        return;
      }
      if (!action) return;
      this.loading.set(true);
      untracked(() => {
        void this.commands
          .actionDetail(action.id, selection)
          .then((detail) => {
            if (this.request === request) this.detail.set(detail);
          })
          .catch((error) => {
            if (this.request === request) this.error.set(String(error));
          })
          .finally(() => {
            if (this.request === request) this.loading.set(false);
          });
      });
    });
  }

  pick(id: string): void {
    this.selectedId.set(id);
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
