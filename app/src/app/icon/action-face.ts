import type { Action } from '../commands/commands';

/**
 * The icon an action shows (spec §13.4): its own Lucide name, or `play`
 * when it has none. `<app-icon>` draws the play triangle until the full set
 * loads, and for a name Lucide lacks.
 */
export function actionIcon(action: Pick<Action, 'icon'>): string {
  return action.icon || 'play';
}

/**
 * The side a context menu puts the action's icon on: menus follow the
 * layout's side only, so `icon-only` reads as `icon-left` there.
 */
export function menuSide(action: Pick<Action, 'layout'>): 'left' | 'right' {
  return action.layout === 'icon-right' ? 'right' : 'left';
}
