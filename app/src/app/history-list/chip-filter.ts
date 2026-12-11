import { RefChip } from '../commands/commands';

const PREFIX: Record<RefChip['kind'], string> = {
  local: 'refs/heads/',
  remote: 'refs/remotes/',
  tag: 'refs/tags/',
};

/**
 * The chips a commit shows (spec §14): those of the refs the history shows
 * (`shown`, full ref names, main among them) and HEAD's branch. A hidden
 * ref loses its chip, even on a commit still in the list.
 */
export function visibleChips(chips: readonly RefChip[], shown: readonly string[]): RefChip[] {
  const names = new Set(shown);
  return chips.filter(
    (chip) => (chip.kind === 'local' && chip.head) || names.has(PREFIX[chip.kind] + chip.name),
  );
}
