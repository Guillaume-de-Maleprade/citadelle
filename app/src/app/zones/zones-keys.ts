import type { ZonesStore } from './zones-store';
import { otherZone } from './zones-state';

/** The keys that move the hunk focus: down, then up. */
const DOWN = ['ArrowDown', 'j', 'J'];
const UP = ['ArrowUp', 'k', 'K'];

/**
 * The changes pane keys (spec §16.6), acting on the zones store. The view
 * calls this only when the pane, rather than a text field or a modal, owns
 * focus. No discard binding exists. Returns whether the key was handled.
 */
export function zonesKey(zones: ZonesStore, key: string, shift: boolean): boolean {
  const zone = zones.activeZone();
  if (key === 'Escape') {
    zones.clearLines();
    return true;
  }
  if (key === 'Tab') {
    tabToOtherZone(zones);
    return true;
  }
  if (shift && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    zones.setAllCollapsed(key === 'ArrowLeft');
    return true;
  }
  if (shift && (key === 'ArrowDown' || key === 'ArrowUp')) {
    zones.extendByLine(key === 'ArrowDown' ? 1 : -1);
    return true;
  }
  // Hunk keys act only on an expanded zone (spec §16.6).
  if (!zones.expanded()[zone]) return false;
  if (DOWN.includes(key) || UP.includes(key)) {
    moveHunkFocus(zones, DOWN.includes(key) ? 1 : -1);
    return true;
  }
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const focused = zones.focused()[zone] ?? zones.hunkOrder(zone)[0];
    if (focused) {
      zones.focusHunk(zone, focused, false);
      zones.setCollapsed(zone, focused.path, key === 'ArrowLeft');
    }
    return true;
  }
  if (key === ' ') {
    void zones.moveFocused();
    return true;
  }
  return false;
}

/** Tab: the other zone becomes active and expands. It skips a hidden zone,
 * so with one shown zone it does nothing (spec §16.6). */
function tabToOtherZone(zones: ZonesStore): void {
  const next = otherZone(zones.activeZone());
  if (!zones.shown()[next]) return;
  zones.activeZone.set(next);
  zones.open.update((open) => ({ ...open, [next]: true }));
  if (!zones.focused()[next]) zones.focusHunk(next, zones.hunkOrder(next)[0] ?? null);
}

/** Down / up: the next or previous hunk of the active zone, kept in range. */
function moveHunkFocus(zones: ZonesStore, delta: 1 | -1): void {
  const zone = zones.activeZone();
  const order = zones.hunkOrder(zone);
  const focused = zones.focused()[zone];
  const index = order.findIndex((row) => row.path === focused?.path && row.hunk === focused.hunk);
  const at =
    index < 0
      ? delta > 0
        ? 0
        : order.length - 1
      : Math.max(0, Math.min(order.length - 1, index + delta));
  zones.focusHunk(zone, order[at] ?? null);
  zones.clearLines();
}
