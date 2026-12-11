import { Service, computed, inject, signal } from '@angular/core';

import { RunOutcome } from '../commands/commands';
import { RepoStore } from '../repo-store';

/** The muted counter shows the subject length past this many characters (spec §17.1). */
export const SUBJECT_LIMIT = 72;

/** An `output = "message"` run filling the box (spec §17.3). */
export interface Fill {
  runId: number;
  /** The action's label, for "Running <label>…". */
  label: string;
  /** The repo whose box it fills, even after a repo switch. */
  repo: string;
}

/** What a message run's end did to the box. */
export type FillResult =
  /** The trimmed stdout replaced the text: no success toast. */
  | 'replaced'
  /** Exit 0 with empty stdout: sticky toast "<label> returned no text". */
  | 'noText'
  /** A failure, timeout or cancel: the usual toast, the box as it was. */
  | 'untouched';

/** The text a message run left behind, for Ctrl+Z (spec §17.3). */
interface Replaced {
  previous: string;
  text: string;
}

/** The message field grows to this many lines, then scrolls (spec §17.1). */
export const MAX_FIELD_LINES = 8;

/** The message field's height in lines: one per line of `text`, 1 to `MAX_FIELD_LINES`. */
export function fieldLines(text: string): number {
  return Math.min(MAX_FIELD_LINES, text.split(/\r?\n/).length);
}

/** The first line's length when it runs past `SUBJECT_LIMIT`, else `null`. */
export function subjectOverflow(text: string): number | null {
  const subject = text.split(/\r?\n/, 1)[0];
  return subject.length > SUBJECT_LIMIT ? subject.length : null;
}

/**
 * The commit box text (spec §17.1): kept per repo for the session and never
 * touched by refreshes; only typing, a commit, a message run and an
 * operation's pre-fill (spec §24.3) change it.
 */
@Service()
export class CommitText {
  private readonly repos = inject(RepoStore);

  private readonly texts = signal<ReadonlyMap<string, string>>(new Map());
  private readonly replaced = new Map<string, Replaced>();
  /** The operation message each repo's box was last filled from (spec §24.3). */
  private readonly prefills = signal<ReadonlyMap<string, string>>(new Map());

  /** The message run going in each repo, by root (one run at a time per tab). */
  private readonly fills = signal<ReadonlyMap<string, Fill>>(new Map());

  /** The open repo's box text. */
  readonly text = computed(() => {
    const repo = this.repos.repo();
    return repo ? (this.texts().get(repo.root) ?? '') : '';
  });

  /** A message run is filling the open repo's box: it is read-only. */
  readonly filling = computed(() => {
    const root = this.repos.repo()?.root;
    return root === undefined ? null : (this.fills().get(root) ?? null);
  });

  /** The open repo's box holds the untouched pre-fill: gold border and hint. */
  readonly prefilled = computed(() => {
    const repo = this.repos.repo();
    const prefill = repo ? this.prefills().get(repo.root) : undefined;
    return prefill !== undefined && prefill === this.text();
  });

  /**
   * The operation's message as the latest read found it (`null`: no
   * operation, or no message). It replaces the box text only when it
   * differs from the one the box was last filled from: when the operation
   * starts or its message file changes, never on other refreshes (spec §24.3).
   */
  prefill(repo: string, message: string | null): void {
    const last = this.prefills().get(repo);
    if (message === null) {
      if (last !== undefined) this.writePrefill(repo, null);
      return;
    }
    if (message === last || this.fills().has(repo)) return;
    this.writePrefill(repo, message);
    this.write(repo, message);
  }

  /** Typing in the open repo's box. */
  set(text: string): void {
    const repo = this.repos.repo();
    if (!repo || this.filling()) return;
    this.write(repo.root, text);
  }

  /** Empties `repo`'s box, after its commit went through. */
  clear(repo: string): void {
    this.write(repo, '');
  }

  /**
   * Ctrl+Z right after a message run: brings back the text it replaced.
   * Returns false when there is nothing of ours to undo (the field's own
   * undo applies).
   */
  undo(): boolean {
    const repo = this.repos.repo();
    if (!repo) return false;
    const replaced = this.replaced.get(repo.root);
    if (!replaced || replaced.text !== this.text()) return false;
    this.write(repo.root, replaced.previous);
    return true;
  }

  /** A message run started on the open repo. */
  started(runId: number, label: string): void {
    const repo = this.repos.repo();
    if (repo)
      this.fills.update((fills) =>
        new Map(fills).set(repo.root, { runId, label, repo: repo.root }),
      );
  }

  /** Forgets `repo`'s box: its tab closed (`docs/spec/tabs.md`). */
  drop(repo: string): void {
    const texts = new Map(this.texts());
    texts.delete(repo);
    this.texts.set(texts);
    this.writePrefill(repo, null);
    this.replaced.delete(repo);
    const fills = new Map(this.fills());
    fills.delete(repo);
    this.fills.set(fills);
  }

  /**
   * A message run ended: exit 0 with text replaces the box, trimmed; anything
   * else leaves it as it was.
   */
  ended(runId: number, outcome: RunOutcome | null, stdout: string | null): FillResult {
    const fill = [...this.fills().values()].find((fill) => fill.runId === runId);
    if (!fill) return 'untouched';
    const fills = new Map(this.fills());
    fills.delete(fill.repo);
    this.fills.set(fills);
    if (outcome?.kind !== 'exited' || outcome.code !== 0) return 'untouched';
    const text = (stdout ?? '').trim();
    if (!text) return 'noText';
    const previous = this.texts().get(fill.repo) ?? '';
    this.write(fill.repo, text);
    this.replaced.set(fill.repo, { previous, text });
    return 'replaced';
  }

  private writePrefill(repo: string, message: string | null): void {
    const prefills = new Map(this.prefills());
    if (message === null) prefills.delete(repo);
    else prefills.set(repo, message);
    this.prefills.set(prefills);
  }

  private write(repo: string, text: string): void {
    const texts = new Map(this.texts());
    texts.set(repo, text);
    this.texts.set(texts);
  }
}
