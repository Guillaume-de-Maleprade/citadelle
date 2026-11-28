import {
  CommitDetails,
  HEAD_SCOPE,
  HeadState,
  HistoryScope,
  Commit,
  WorkingDirCounts,
} from '../commands/commands';
import { KeptDetails } from './commit-details';
import { HistorySelection, WORKING_DIR, click } from './history-selection';
import { KeptMerges } from './merge-store';

/** The history's part of a tab's kept view (`docs/spec/tabs.md`). */
export interface KeptHistory {
  scope: HistoryScope;
  /** The repo's kept All branches choice (spec §14). */
  allBranches: boolean;
  pages: Commit[];
  /** `null`: every merge collapsed. */
  merges: KeptMerges | null;
  complete: boolean;
  counts: WorkingDirCounts | null;
  head: HeadState | null;
  selection: HistorySelection;
  externalDetailsSha: string | null;
  details: KeptDetails;
}

/** A repo with nothing read yet: HEAD's scope, the working-directory row selected. */
export const NO_HISTORY: KeptHistory = {
  scope: HEAD_SCOPE,
  allBranches: false,
  pages: [],
  merges: null,
  complete: false,
  counts: null,
  head: null,
  selection: click(WORKING_DIR),
  externalDetailsSha: null,
  details: { details: null, cache: new Map<string, CommitDetails>() },
};
