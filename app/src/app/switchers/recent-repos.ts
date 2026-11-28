import { signal } from '@angular/core';

import { Commands, RecentRepo } from '../commands/commands';

/** The recent repos list (spec §11), as the backend keeps it. */
export class RecentRepos {
  /** Most recent first, missing ones marked. */
  readonly list = signal<RecentRepo[]>([]);

  constructor(
    private readonly commands: Commands,
    private readonly fail: (message: string) => void,
  ) {}

  /** Reads the list again, missing marks included. */
  async load(): Promise<void> {
    try {
      this.list.set(await this.commands.recentRepos());
    } catch (message) {
      this.fail(String(message));
    }
  }

  /** Takes a repo off the list (a missing repo's Remove entry). */
  async forget(path: string): Promise<void> {
    try {
      await this.commands.forgetRepo(path);
    } catch (message) {
      this.fail(String(message));
    }
    await this.load();
  }
}
