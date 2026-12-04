import { DestroyRef, Service, inject, signal } from '@angular/core';
import { Commands } from '../commands/commands';

/** What the update prompt shows (#198). */
export type UpdatePrompt =
  | { kind: 'available'; version: string; notes: string | null }
  | { kind: 'up-to-date' }
  | { kind: 'failed'; message: string };

/**
 * The in-app updater (#198): the startup check, Check for updates and the
 * update prompt. Later closes the prompt for this session; the next launch
 * checks again.
 */
@Service()
export class UpdateStore {
  private readonly commands = inject(Commands);
  /** The prompt shown, if any. */
  readonly prompt = signal<UpdatePrompt | null>(null);
  /** Install and restart is downloading and verifying the update. */
  readonly installing = signal(false);
  /** Why the last Install and restart failed, shown in the prompt. */
  readonly installError = signal<string | null>(null);

  constructor() {
    // The Settings window's Check for updates runs here, in the main window.
    const stop = this.commands.onShowUpdateCheck(() => void this.check());
    inject(DestroyRef).onDestroy(() => void stop.then((unlisten) => unlisten()));
  }

  /**
   * The startup check: the prompt only when a newer version exists. A
   * failure shows nothing; the backend has logged it.
   */
  async checkAtStartup(): Promise<void> {
    const found = await this.checkResult();
    if (found.kind === 'available') this.show(found);
  }

  /** Check for updates: the same check, reporting "up to date" or the error too. */
  async check(): Promise<void> {
    this.show(await this.checkResult());
  }

  /** One check, as the prompt would show it. */
  private async checkResult(): Promise<UpdatePrompt> {
    try {
      const update = await this.commands.checkForUpdate();
      return update ? { kind: 'available', ...update } : { kind: 'up-to-date' };
    } catch (error) {
      return { kind: 'failed', message: String(error) };
    }
  }

  /** Later, or closing the result: hides the prompt until the next check. */
  later(): void {
    if (!this.installing()) this.prompt.set(null);
  }

  /**
   * Install and restart: the backend downloads the update, refuses it unless
   * its signature matches, installs it and relaunches the app. Returns only
   * when that fails.
   */
  async install(): Promise<void> {
    this.installing.set(true);
    this.installError.set(null);
    try {
      await this.commands.installUpdate();
    } catch (error) {
      this.installError.set(String(error));
    } finally {
      this.installing.set(false);
    }
  }

  private show(prompt: UpdatePrompt): void {
    this.installError.set(null);
    this.prompt.set(prompt);
  }
}
