/**
 * What changed in the open repo since the last refresh (spec §23.3; Rust:
 * `citadelle_git::watch::RepoChanges`). Batches merge by OR.
 */
export interface RepoChanges {
  /** `HEAD`, `refs/` or `packed-refs`. */
  refs: boolean;
  index: boolean;
  /** A file of the working tree. */
  workingTree: boolean;
  /** An operation marker (spec §24.1). */
  operation: boolean;
  /** A watcher overflow or error, F5 or window focus: refresh everything. */
  overflow: boolean;
}

export const NO_CHANGES: RepoChanges = {
  refs: false,
  index: false,
  workingTree: false,
  operation: false,
  overflow: false,
};

/** A full refresh (spec §23.6). */
export const EVERYTHING: RepoChanges = { ...NO_CHANGES, overflow: true };

export function mergeChanges(a: RepoChanges | null, b: RepoChanges): RepoChanges {
  if (!a) return { ...b };
  return {
    refs: a.refs || b.refs,
    index: a.index || b.index,
    workingTree: a.workingTree || b.workingTree,
    operation: a.operation || b.operation,
    overflow: a.overflow || b.overflow,
  };
}
