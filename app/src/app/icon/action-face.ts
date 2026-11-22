import type { Action } from '../commands/commands';
import { isPackName, splitIcon } from './icon-pack';
import { isIconName } from './built-in-icons';

/**
 * The icon an action shows (spec §13.4): its own, a bare name or
 * `pack:name`, or the play triangle. A name inside a pack is checked once
 * the pack loads: `<app-icon>` draws the triangle for a name it lacks.
 */
export function actionIcon(action: Pick<Action, 'icon'>): string {
  if (!action.icon) return 'run';
  const { pack, name } = splitIcon(action.icon);
  const known = pack === null ? isIconName(name) : isPackName(pack);
  return known ? action.icon : 'run';
}

/**
 * The side a context menu puts the action's icon on: menus follow the
 * layout's side only, so `icon-only` reads as `icon-left` there.
 */
export function menuSide(action: Pick<Action, 'layout'>): 'left' | 'right' {
  return action.layout === 'icon-right' ? 'right' : 'left';
}
