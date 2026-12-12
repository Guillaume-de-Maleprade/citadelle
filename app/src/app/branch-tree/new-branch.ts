import { Service, effect, inject, signal, untracked } from '@angular/core';

import { Commands, PlacedAction } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { MenuEntry } from '../menus/menu-store';
import { RepoStore } from '../repo-store';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';

/** The built-in the LOCAL `+` and a local folder's menu run (#289). */
const NEW_BRANCH = 'builtin.new-branch';
/** Where the tree finds and launches it: its built-in place. */
const PLACE = 'palette';

/**
 * The branch tree's New branch (spec §19.2, §19.4): finds `builtin.new-branch`
 * among the palette's actions, starts it with a start name, and keeps the
 * name of the branch a successful run made for the tree to reveal.
 */
@Service()
export class NewBranch {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly starter = inject(ActionStarter);

  /** The action as the palette places it; `null` when the config has none. */
  readonly action = signal<PlacedAction | null>(null);
  private made: string | null = null;
  private reads = 0;

  constructor() {
    const config = inject(ConfigStore);
    // The `+` and the folder entry follow the config and the open repo.
    effect(() => {
      this.repos.repo();
      config.actions();
      untracked(() => void this.read());
    });
    this.runs.succeeded.subscribe(({ id, repo, values }) => {
      const name = values['name'];
      if (id === NEW_BRANCH && repo === this.repos.repo()?.root && typeof name === 'string')
        this.made = name;
    });
  }

  /** Why it is greyed, `null` when it can start. */
  reason(): string | null {
    const action = this.action();
    return action ? this.runs.reason(action) : null;
  }

  /** Opens its dialog with `prefix` typed: empty for the `+`, `feat/` for a folder. */
  async start(prefix = ''): Promise<void> {
    const action = this.action();
    if (!action) return;
    await this.starter.request(PLACE, action, { kind: 'nothing' }, { values: { name: prefix } });
  }

  /** A folder's menu entry, with the folder path and a slash typed. */
  folderEntry(path: string): MenuEntry {
    return {
      label: 'New branch',
      run: () => void this.start(`${path}/`),
      greyed: () => this.reason(),
    };
  }

  /** The branch a run just made, once: the next tree refresh reveals it. */
  takeMade(): string | null {
    const made = this.made;
    this.made = null;
    return made;
  }

  private async read(): Promise<void> {
    const read = ++this.reads;
    let action: PlacedAction | null = null;
    if (this.repos.repo()) {
      try {
        const placed = await this.commands.placeActions(PLACE, { kind: 'nothing' });
        action = placed.find((a) => a.id === NEW_BRANCH) ?? null;
      } catch {
        // No `+` and no folder entry.
      }
    }
    if (read === this.reads) this.action.set(action);
  }
}
