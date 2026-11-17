import { Service, computed, inject, signal } from '@angular/core';

import { Commands, TrustReviewView } from '../commands/commands';
import { ConfigStore } from '../config-store';

/**
 * Repo file trust in the window (spec §8): the untrusted banner and the
 * trust review. Trusting happens here only; the decision names the hash the
 * review showed, so a file that changed under the dialog is refused.
 */
@Service()
export class TrustStore {
  private readonly commands = inject(Commands);
  private readonly config = inject(ConfigStore);

  /** The review being shown, `null` while closed. */
  readonly review = signal<TrustReviewView | null>(null);
  /** Why the last Trust or Ignore failed, shown in the review. */
  readonly error = signal<string | null>(null);

  /** The banner text for an untrusted repo file; ignored files show none. */
  readonly banner = computed(() => {
    const file = this.config.repoFile();
    if (file?.trust !== 'untrusted') return null;
    const count = file.actionCount;
    return `This repo defines ${count} action${count === 1 ? '' : 's'}`;
  });

  async openReview(): Promise<void> {
    this.error.set(null);
    try {
      this.review.set(await this.commands.repoFileReview());
    } catch (message) {
      this.error.set(String(message));
    }
  }

  trust(): Promise<void> {
    return this.decide((hash) => this.commands.trustRepoFile(hash));
  }

  ignore(): Promise<void> {
    return this.decide((hash) => this.commands.ignoreRepoFile(hash));
  }

  cancel(): void {
    this.review.set(null);
    this.error.set(null);
  }

  private async decide(call: (hash: string) => Promise<void>): Promise<void> {
    const review = this.review();
    if (!review) return;
    try {
      await call(review.hash);
      this.cancel();
    } catch (message) {
      this.error.set(String(message));
    }
  }
}
