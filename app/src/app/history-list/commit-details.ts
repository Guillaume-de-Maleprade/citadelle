import { signal } from '@angular/core';

import { Commands, CommitDetails } from '../commands/commands';
import { deepEqual } from '../refresh/deep-equal';

/** How many commits' details stay in memory for quick reselection. */
const DETAILS_CACHE_SIZE = 50;

/** The details part of a tab's kept view (`docs/spec/tabs.md`). */
export interface KeptDetails {
  details: CommitDetails | null;
  cache: ReadonlyMap<string, CommitDetails>;
}

/**
 * The commit details pane's data (spec §15): the details of the commit
 * `sha()` names, read once and kept by SHA (a commit never changes).
 */
export class CommitDetailsLoader {
  /** The details of `sha()`, once read; `null` while loading. */
  readonly details = signal<CommitDetails | null>(null, { equal: deepEqual });
  private readonly cache = new Map<string, CommitDetails>();
  /** Bumped on every repo switch, so a late answer from the old repo is dropped. */
  private generation = 0;

  constructor(
    private readonly commands: Commands,
    private readonly sha: () => string | null,
    private readonly fail: (message: string) => void,
  ) {}

  /** Shows `sha()`'s details: cached ones at once, others once read. */
  async load(): Promise<void> {
    const sha = this.sha();
    const cached = sha === null ? undefined : this.cache.get(sha);
    this.details.set(cached ?? null);
    if (sha === null || cached) return;
    const generation = this.generation;
    // A late answer is dropped: the repo switched or the selection moved on.
    const current = () => generation === this.generation && this.sha() === sha;
    try {
      const details = await this.commands.commitDetails(sha);
      if (generation !== this.generation) return;
      this.cache.set(details.sha, details);
      if (this.cache.size > DETAILS_CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
      if (current()) this.details.set(details);
    } catch (message) {
      if (current()) this.fail(String(message));
    }
  }

  save(): KeptDetails {
    return { details: this.details(), cache: new Map(this.cache) };
  }

  /** Another repo shows, with its kept details. */
  restore(kept: KeptDetails): void {
    this.generation++;
    this.details.set(kept.details);
    this.cache.clear();
    for (const [sha, details] of kept.cache) this.cache.set(sha, details);
  }
}
