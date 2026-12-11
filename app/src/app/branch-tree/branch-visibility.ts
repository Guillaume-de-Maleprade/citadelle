import { TreeRef } from '../commands/commands';

/** What the history shows of a branch tree section when nothing else decides (spec §19.3). */
const SECTION_DEFAULT: Record<TreeRef['kind'], boolean> = {
  local: true,
  remote: false,
  tag: true,
};

/**
 * The saved branch visibility rules: shown (`true`) or hidden (`false`), by
 * full ref name (a branch's own choice) or by wildcard pattern (a folder or
 * section rule, such as `refs/heads/feature/*`).
 */
export type VisibilityRules = Record<string, boolean>;

/** The branch tree data the visibility of its refs depends on. */
export interface VisibilityInput {
  /** The tree's refs; the `current` one is HEAD's branch. */
  refs: TreeRef[];
  /** The main branch's full ref name, `null` when the repo has none. */
  main: string | null;
  /** The pinned refs' full names. */
  pins: string[];
  /** The repo's saved rules; a rule for a ref the tree lacks is ignored. */
  visibilityRules: VisibilityRules;
}

/** Why a ref always shows: HEAD's branch, main, or a pinned branch. */
export type LockReason = 'head' | 'main' | 'pinned';

/** A branch row's eye (spec §19.2). */
export type EyeState = { state: 'on' | 'off' } | { state: 'locked'; reason: LockReason };

/** A folder or section row's eye: `mixed` when its branches differ. */
export type FolderEyeState = { state: 'on' | 'off' | 'mixed' };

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

/** What each kind of ref's full name starts with. */
export const REF_PREFIX: Record<TreeRef['kind'], string> = {
  local: 'refs/heads/',
  remote: 'refs/remotes/',
  tag: 'refs/tags/',
};

/** The section a full ref name or folder prefix belongs to. */
function sectionOf(name: string): TreeRef['kind'] {
  const kinds = Object.keys(REF_PREFIX) as TreeRef['kind'][];
  return kinds.find((kind) => name.startsWith(REF_PREFIX[kind])) ?? 'tag';
}

/**
 * Whether a ref named `name` with no choice of its own shows: the deepest
 * folder or section rule over it, else its section default.
 */
function ruled(name: string, rules: VisibilityRules): boolean {
  let depth = -1;
  let shown = SECTION_DEFAULT[sectionOf(name)];
  for (const [pattern, value] of Object.entries(rules)) {
    if (!pattern.endsWith('/*')) continue;
    const prefix = pattern.slice(0, -1);
    if (name.startsWith(prefix) && prefix.length > depth) {
      depth = prefix.length;
      shown = value;
    }
  }
  return shown;
}

/**
 * Precedence, strongest first: locked, the branch's own choice, the deepest
 * folder or section rule, the section default.
 */
export function eyeState(ref: TreeRef, input: VisibilityInput): EyeState {
  const reason = lockOf(ref, input);
  if (reason) return { state: 'locked', reason };
  const shown = input.visibilityRules[ref.fullName] ?? ruled(ref.fullName, input.visibilityRules);
  return { state: shown ? 'on' : 'off' };
}

/**
 * The eye of the folder or section whose refs' full names start with
 * `prefix` (such as `refs/heads/feature/` or `refs/remotes/`). Locked
 * branches don't count; with no free branch, the folder shows what a new
 * branch in it would get.
 */
export function folderEye(prefix: string, input: VisibilityInput): FolderEyeState {
  const states = new Set(
    input.refs
      .filter((ref) => ref.fullName.startsWith(prefix))
      .map((ref) => eyeState(ref, input).state)
      .filter((state) => state !== 'locked'),
  );
  if (states.size > 1) return { state: 'mixed' };
  const [state] = states;
  return {
    state: (state ?? (ruled(prefix, input.visibilityRules) ? 'on' : 'off')) as 'on' | 'off',
  };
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

/** The rules after toggling `ref`'s eye; unchanged when it is locked. */
export function toggleBranch(ref: TreeRef, input: VisibilityInput): VisibilityRules {
  const eye = eyeState(ref, input);
  if (eye.state === 'locked') return input.visibilityRules;
  return { ...input.visibilityRules, [ref.fullName]: eye.state === 'off' };
}

/**
 * The rules after toggling the folder or section of `prefix`: a wildcard
 * rule for it replaces every choice and deeper rule under it. An `off` folder
 * shows, an `on` one hides, a `mixed` one shows.
 */
export function toggleFolder(prefix: string, input: VisibilityInput): VisibilityRules {
  const shown = folderEye(prefix, input).state !== 'on';
  const kept = Object.entries(input.visibilityRules).filter(([name]) => !name.startsWith(prefix));
  return { ...Object.fromEntries(kept), [`${prefix}*`]: shown };
}
