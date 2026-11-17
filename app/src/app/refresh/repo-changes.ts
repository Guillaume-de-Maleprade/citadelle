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

/**
 * The refresh table (spec §23.3): ref changes reload the history (and later
 * the branch switcher and tree) and both zones.
 */
export function touchesHistory(changes: RepoChanges): boolean {
  return changes.refs || changes.overflow;
}

/**
 * Everything the watcher reports reloads both zones and the working-directory
 * row's counts: refs, the index, a working-tree file (whose diff is part of
 * its zone) and an operation marker. The repo file's reload is the config's
 * own watch (§25).
 */
export function touchesZones(changes: RepoChanges): boolean {
  return (
    changes.refs || changes.index || changes.workingTree || changes.operation || changes.overflow
  );
}
