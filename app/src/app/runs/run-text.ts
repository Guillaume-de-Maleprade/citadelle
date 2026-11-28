/** What actions and runs show as text: greyed-out reasons, tooltips, outcomes (spec §6.5, §6.7, §9). */

import { PlacedAction } from '../commands/commands';
import type { ActiveRun, RunEnd } from './run-store';

/** The greyed-out reason shown for `action`, or `null` when it can run (spec §6.5). */
export function greyedReason(action: PlacedAction, active: ActiveRun | null): string | null {
  if (active) return `${active.label} is running`;
  return action.greyed;
}

/**
 * An action's tooltip (spec §6.7): its description, then "Runs" with the
 * resolved command, then its shortcut, then the greyed-out reason.
 */
export function tooltip(action: PlacedAction, reason: string | null): string {
  const parts: string[] = [];
  if (action.description) parts.push(action.description);
  if (action.resolved) parts.push(`Runs: ${action.resolved}`);
  if (action.shortcut) parts.push(`Shortcut: ${action.shortcut}`);
  if (reason) parts.push(reason);
  return parts.join('\n');
}

/**
 * The tooltip of an action's button (spec §6.7, §20): the label first when
 * the button hides it (`icon-only`), then the usual tooltip.
 */
export function buttonTooltip(action: PlacedAction, reason: string | null): string {
  const tip = tooltip(action, reason);
  if (action.layout !== 'icon-only') return tip;
  return tip ? `${action.label}\n${tip}` : action.label;
}

/** "exit code 1", "timed out after 30 s", "cancelled". */
export function outcomeText(outcome: RunEnd['outcome']): string {
  switch (outcome.kind) {
    case 'exited':
      return `exit code ${outcome.code}`;
    case 'timedOut':
      return `timed out after ${outcome.seconds} s`;
    case 'cancelled':
      return 'cancelled';
    case 'notStarted':
      return 'not started';
  }
}
