import { TreeRef } from '../commands/commands';

/** What the history shows of a branch tree section when nothing else decides (spec §19.3). */
const SECTION_DEFAULT: Record<TreeRef['kind'], boolean> = {
  local: true,
  remote: false,
  tag: true,
};

/** The branch tree data the visibility of its refs depends on. */
export interface VisibilityInput {
  /** The tree's refs; the `current` one is HEAD's branch. */
  refs: TreeRef[];
  /** The main branch's full ref name, `null` when the repo has none. */
  main: string | null;
}

/**
 * The full names of the refs the history shows next to HEAD (spec §14), in
 * tree order. HEAD's branch and main are locked on; every other ref takes
 * its section default.
 */
export function shownRefs({ refs, main }: VisibilityInput): string[] {
  return refs
    .filter((ref) => ref.current || ref.fullName === main || SECTION_DEFAULT[ref.kind])
    .map((ref) => ref.fullName);
}
