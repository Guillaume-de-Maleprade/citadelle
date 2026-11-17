import { Service, computed, inject, signal } from '@angular/core';

import { Commands, Commit, Repo } from './commands/commands';

/** The window's state: the git check, the open repo and its history (spec §11). */
@Service()
export class RepoStore {
  private readonly commands = inject(Commands);

  /** Set when git is missing or too old; the window then opens no repo (spec §3). */
  readonly gitProblem = signal<string | null>(null);
  readonly repo = signal<Repo | null>(null);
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
  }

  /** Asks for a folder and opens the repo holding it, with its first history page. */
  async openFolder(): Promise<void> {
    if (this.gitProblem()) return;
    const path = await this.commands.pickFolder();
    if (path === null) return;
    try {
      const repo = await this.commands.openRepo(path);
      const commits = await this.commands.historyPage(0);
      this.repo.set(repo);
      this.commits.set(commits);
      this.toast.set(null);
    } catch (message) {
      this.toast.set(String(message));
    }
  }

  dismissToast(): void {
    this.toast.set(null);
  }
}
