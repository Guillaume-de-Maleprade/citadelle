import { Service, computed, inject, signal } from '@angular/core';

import { Commands, Commit, HEAD_SCOPE, HistoryScope, Repo } from './commands/commands';

/** The window's state: the git check, the open repo and its history (spec §11). */
@Service()
export class RepoStore {
  private readonly commands = inject(Commands);

  /** False until the startup git check has answered; nothing opens before. */
  readonly gitChecked = signal(false);
  /** Set when git is missing or too old; the window then opens no repo (spec §3). */
  readonly gitProblem = signal<string | null>(null);
  readonly repo = signal<Repo | null>(null);
  /** The one value the history list is built from (spec §14); `HEAD` for now. */
  readonly scope = signal<HistoryScope>(HEAD_SCOPE);
  readonly commits = signal<Commit[]>([]);
  /** The latest failure, shown as a toast. */
  readonly toast = signal<string | null>(null);

  /** The repo folder's name, for the top bar. */
  readonly repoName = computed(
    () => this.repo()?.root.split('/').filter(Boolean).at(-1) ?? null,
  );

  /** Runs the startup git check. */
  async start(): Promise<void> {
    const check = await this.commands.checkGit();
    this.gitProblem.set(check.ok ? null : check.message);
    this.gitChecked.set(true);
  }

  /** Asks for a folder and opens the repo holding it, with its first history page. */
  async openFolder(): Promise<void> {
    if (!this.gitChecked() || this.gitProblem()) return;
    const path = await this.commands.pickFolder();
    if (path === null) return;
    try {
      // Once opened, the backend has switched repo: the window follows at once
      // (spec §11, switching replaces everything), even if the history read fails.
      this.repo.set(await this.commands.openRepo(path));
      this.commits.set([]);
      this.toast.set(null);
      this.commits.set(await this.commands.historyPage(this.scope(), 0));
    } catch (message) {
      this.toast.set(String(message));
    }
  }

  dismissToast(): void {
    this.toast.set(null);
  }
}
