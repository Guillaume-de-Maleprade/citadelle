import { TreeRef } from '../commands/commands';

/** What the history shows of a branch tree section when nothing else decides (spec §19.3). */
const SECTION_DEFAULT: Record<TreeRef['kind'], boolean> = {
  local: true,
  remote: false,
  tag: true,
};

/** Shown (`true`) or hidden (`false`), by full ref name: the saved branch visibility rules. */
export type VisibilityChoices = Record<string, boolean>;

/** The branch tree data the visibility of its refs depends on. */
export interface VisibilityInput {
  /** The tree's refs; the `current` one is HEAD's branch. */
  refs: TreeRef[];
  /** The main branch's full ref name, `null` when the repo has none. */
  main: string | null;
  /** The pinned refs' full names. */
  pins: string[];
  /** The repo's saved choices; a choice for a ref the tree lacks is ignored. */
  choices: VisibilityChoices;
}

/** Why a ref always shows: HEAD's branch, main, or a pinned branch. */
export type LockReason = 'head' | 'main' | 'pinned';

/** A branch row's eye (spec §19.2). */
export type EyeState = { state: 'on' | 'off' } | { state: 'locked'; reason: LockReason };

/** The locked eye's tooltip. */
export const LOCK_TOOLTIP: Record<LockReason, string> = {
  head: 'The current branch always shows',
  main: 'The main branch always shows',
  pinned: 'Pinned branches always show',
};

function lockOf(ref: TreeRef, { main, pins }: VisibilityInput): LockReason | null {
  if (ref.current) return 'head';
  if (ref.fullName === main) return 'main';
  if (pins.includes(ref.fullName)) return 'pinned';
  return null;
}

/** Precedence, strongest first: locked, the branch's own choice, the section default. */
export function eyeState(ref: TreeRef, input: VisibilityInput): EyeState {
  const reason = lockOf(ref, input);
  if (reason) return { state: 'locked', reason };
  const shown = input.choices[ref.fullName] ?? SECTION_DEFAULT[ref.kind];
  return { state: shown ? 'on' : 'off' };
}

/**
 * The full names of the refs the history shows next to HEAD (spec §14), in
 * tree order.
 */
export function shownRefs(input: VisibilityInput): string[] {
  return input.refs
    .filter((ref) => eyeState(ref, input).state !== 'off')
    .map((ref) => ref.fullName);
}

/** The choices after toggling `ref`'s eye; unchanged when it is locked. */
export function toggleBranch(ref: TreeRef, input: VisibilityInput): VisibilityChoices {
  const eye = eyeState(ref, input);
  if (eye.state === 'locked') return input.choices;
  return { ...input.choices, [ref.fullName]: eye.state === 'off' };
}
