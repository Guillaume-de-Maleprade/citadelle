import type { Action } from '../commands/commands';
import { IconName, isIconName } from './icon-set';

/** The icon an action shows: its own, or the play triangle (spec §13.4). */
export function actionIcon(action: Pick<Action, 'icon'>): IconName {
  return action.icon && isIconName(action.icon) ? action.icon : 'run';
}

/**
 * The side a context menu puts the action's icon on: menus follow the
 * layout's side only, so `icon-only` reads as `icon-left` there.
 */
export function menuSide(action: Pick<Action, 'layout'>): 'left' | 'right' {
  return action.layout === 'icon-right' ? 'right' : 'left';
}
