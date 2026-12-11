/** The working-directory pane's view state (spec §16), as a tab keeps it (`docs/spec/tabs.md`). */

import { WorkingDirChanges, Zone } from '../commands/commands';
import { LineSelection } from './line-selection';

/** The files picked by clicking their headers, in one zone (spec §16.3). */
export interface FileSelection {
  zone: Zone;
  paths: ReadonlySet<string>;
  /** Where a Shift-click range starts. */
  anchor: string | null;
}

export const NO_FILES: FileSelection = { zone: 'unstaged', paths: new Set(), anchor: null };

export interface HunkFocus {
  path: string;
  hunk: number;
}

/** The zones' part of a tab's kept view. */
export interface KeptZones {
  changes: WorkingDirChanges | null;
  files: FileSelection;
  lines: LineSelection | null;
  focused: Record<Zone, HunkFocus | null>;
  activeZone: Zone;
  /** Each zone's expanded flag (spec §16.1); in memory only, never in app state. */
  open: ZoneOpen;
}

/** Which zones are expanded. */
export type ZoneOpen = Readonly<Record<Zone, boolean>>;

/** A new tab: Unstaged expanded, Staged collapsed (spec §16.1). */
export const DEFAULT_OPEN: ZoneOpen = { unstaged: true, staged: false };

/** No repo read yet: nothing picked or focused. */
export const NO_ZONES: KeptZones = {
  changes: null,
  files: NO_FILES,
  lines: null,
  focused: { unstaged: null, staged: null },
  activeZone: 'unstaged',
  open: DEFAULT_OPEN,
};

/** Which zones the pane shows: a zone with no files hides, and Unstaged
 * counts conflicted files. Both show until the first read. */
export function shownZones(changes: WorkingDirChanges | null): ZoneOpen {
  if (!changes) return { unstaged: true, staged: true };
  return {
    unstaged: changes.conflicted.length + changes.unstaged.length > 0,
    staged: changes.staged.length > 0,
  };
}

/** Which zones show their files: a hidden zone never does, and the only
 * shown zone always does, whatever its `open` flag says. */
export function expandedZones(shown: ZoneOpen, open: ZoneOpen): ZoneOpen {
  const both = shown.unstaged && shown.staged;
  return {
    unstaged: shown.unstaged && (open.unstaged || !both),
    staged: shown.staged && (open.staged || !both),
  };
}
