import { RefChip } from '../commands/commands';
import { REF_PREFIX } from '../branch-tree/branch-visibility';

/**
 * The chips a commit shows (spec §14): those of the refs the history shows
 * (`shown`, full ref names, main among them) and HEAD's branch. A hidden
 * ref loses its chip, even on a commit still in the list.
 */
export function visibleChips(chips: readonly RefChip[], shown: readonly string[]): RefChip[] {
  const names = new Set(shown);
  return chips.filter(
    (chip) => (chip.kind === 'local' && chip.head) || names.has(REF_PREFIX[chip.kind] + chip.name),
  );
}
