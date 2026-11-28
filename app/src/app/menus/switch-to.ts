import { RefChip } from '../commands/commands';
import { MenuEntry } from './menu-store';

/** A branch a commit row can switch to: a local one, or a remote to track. */
export type SwitchTarget = { kind: 'local' | 'remote'; name: string };

/**
 * The branches whose tip is a commit, to switch to from its row (#135):
 * local branches but the current one, and remote branches with no local
 * branch of the same name at the commit (`main` hides `origin/main`).
 */
export function switchTargets(refs: readonly RefChip[]): SwitchTarget[] {
  const locals = new Set(refs.filter((ref) => ref.kind === 'local').map((ref) => ref.name));
  return refs.flatMap((ref): SwitchTarget[] => {
    if (ref.kind === 'local') return ref.head ? [] : [{ kind: 'local', name: ref.name }];
    if (ref.kind !== 'remote') return [];
    const branch = ref.name.slice(ref.name.indexOf('/') + 1);
    return locals.has(branch) ? [] : [{ kind: 'remote', name: ref.name }];
  });
}

/**
 * The row menu's Switch to entry: none with no branch to switch to, a flat
 * `Switch to <branch>` for one, a `Switch to ›` submenu for more.
 */
export function switchToEntries(
  refs: readonly RefChip[],
  run: (target: SwitchTarget) => void,
  greyed: () => string | null,
): MenuEntry[] {
  const targets = switchTargets(refs);
  const entry = (label: string, target: SwitchTarget): MenuEntry => ({
    label,
    run: () => run(target),
    greyed,
  });
  if (targets.length === 0) return [];
  if (targets.length === 1) return [entry(`Switch to ${targets[0].name}`, targets[0])];
  return [
    {
      label: 'Switch to',
      run: () => undefined,
      children: targets.map((target) => entry(target.name, target)),
    },
  ];
}
