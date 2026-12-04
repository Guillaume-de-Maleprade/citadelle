/** A newer Citadelle the update check found (#198); Rust: `AvailableUpdate`. */
export interface AvailableUpdate {
  version: string;
  /** The release notes, when the release has any. */
  notes: string | null;
}
