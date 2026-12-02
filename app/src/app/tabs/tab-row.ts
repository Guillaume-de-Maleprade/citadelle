/**
 * The tab row (`docs/spec/tabs.md`) as plain data: the tabs in row order,
 * their groups and the shown tab, with the rules that change it. Each
 * change returns a new row.
 */

/**
 * A group's colors: the 8 commit graph lane tokens, in lane order
 * (`--lane-0` … `--lane-7`). Twin: `GroupColor` in
 * `crates/citadelle-core/src/tabs_state.rs`.
 */
export const GROUP_COLORS = [
  'purple',
  'blue',
  'green',
  'orange',
  'pink',
  'cyan',
  'lime',
  'grey',
] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

/** The theme token a group color paints with. */
export function colorToken(color: GroupColor): string {
  return `var(--lane-${GROUP_COLORS.indexOf(color)})`;
}

/** One tab: a repo's working tree root, `null` for an empty tab. */
export interface Tab {
  id: number;
  path: string | null;
  /** The id of the group holding it. */
  group: number | null;
}

/** A tab group (Chrome-style): a chip with an optional name and a color. */
export interface TabGroup {
  id: number;
  /** Empty: the chip shows a colored dot. */
  name: string;
  color: GroupColor;
  collapsed: boolean;
}

export interface TabRow {
  /** In row order; a group's tabs always sit next to each other. */
  tabs: readonly Tab[];
  groups: readonly TabGroup[];
  /** The id of the shown tab. */
  shown: number;
}

/** False for a tab hidden in a collapsed group. */
export function isVisible(row: TabRow, tab: Tab): boolean {
  return tab.group === null || !row.groups.find((group) => group.id === tab.group)?.collapsed;
}

/** The visible tabs, in row order. */
export function visibleTabs(row: TabRow): Tab[] {
  return row.tabs.filter((tab) => isVisible(row, tab));
}

/**
 * Ctrl+Tab (`delta` 1) and Ctrl+Shift+Tab (-1): the id of the next or
 * previous visible tab in row order, wrapping.
 */
export function stepTab(row: TabRow, delta: 1 | -1): number {
  const visible = visibleTabs(row);
  const at = visible.findIndex((tab) => tab.id === row.shown);
  if (visible.length === 0) return row.shown;
  return visible[(at + delta + visible.length) % visible.length].id;
}

/** Alt+1 … Alt+8: the id of the visible tab at that position; Alt+9: the last one. */
export function tabAt(row: TabRow, position: number): number | null {
  const visible = visibleTabs(row);
  const tab = position === 9 ? visible.at(-1) : visible[position - 1];
  return tab?.id ?? null;
}

/** An empty tab with id `id`. */
export function emptyTab(id: number): Tab {
  return { id, path: null, group: null };
}

/** Groups left with no tabs disappear. */
function dropEmptyGroups(row: TabRow): TabRow {
  const used = new Set(row.tabs.map((tab) => tab.group));
  return { ...row, groups: row.groups.filter((group) => used.has(group.id)) };
}

/**
 * The visible tab nearest to index `at` among `tabs`, the one after it
 * first; `null` when none is visible.
 */
function nearestVisible(row: TabRow, at: number): Tab | null {
  for (let distance = 0; distance < row.tabs.length; distance++) {
    for (const index of [at + distance, at - distance - 1]) {
      const tab = row.tabs[index];
      if (tab && isVisible(row, tab)) return tab;
    }
  }
  return null;
}

/**
 * Closes tab `id`. A shown tab hands over to the nearest visible tab; with
 * none left, an empty tab (`newId`) opens, so the window always has one.
 */
export function closeTab(row: TabRow, id: number, newId: number): TabRow {
  const at = row.tabs.findIndex((tab) => tab.id === id);
  if (at < 0) return row;
  const left = dropEmptyGroups({ ...row, tabs: row.tabs.filter((tab) => tab.id !== id) });
  if (row.shown !== id) return left;
  const next = nearestVisible(left, at);
  if (next) return { ...left, shown: next.id };
  return { ...left, tabs: [...left.tabs, emptyTab(newId)], shown: newId };
}

/** The index of the last tab of group `id`, or -1. */
function spanEnd(tabs: readonly Tab[], id: number): number {
  for (let at = tabs.length - 1; at >= 0; at--) if (tabs[at].group === id) return at;
  return -1;
}

/**
 * Puts tab `id` in `group` (or none), moving it to just after the end of
 * `place`'s span so every group stays together.
 */
function regroup(row: TabRow, id: number, group: number | null, place: number | null): TabRow {
  const tab = row.tabs.find((tab) => tab.id === id);
  if (!tab) return row;
  const tabs = row.tabs.filter((other) => other.id !== id);
  const at = place === null ? row.tabs.indexOf(tab) : spanEnd(tabs, place) + 1;
  tabs.splice(at > 0 ? at : row.tabs.indexOf(tab), 0, { ...tab, group });
  return dropEmptyGroups({ ...row, tabs });
}

/** Collapses or expands group `id`; collapsing moves focus out of it (an empty tab `newId` if needed). */
export function setCollapsed(row: TabRow, id: number, collapsed: boolean, newId: number): TabRow {
  const groups = row.groups.map((group) => (group.id === id ? { ...group, collapsed } : group));
  const next = { ...row, groups };
  const shown = row.tabs.find((tab) => tab.id === row.shown);
  if (!collapsed || shown?.group !== id) return next;
  const nearest = nearestVisible(next, spanEnd(row.tabs, id) + 1);
  if (nearest) return { ...next, shown: nearest.id };
  const tabs = [...row.tabs];
  tabs.splice(spanEnd(tabs, id) + 1, 0, emptyTab(newId));
  return { ...next, tabs, shown: newId };
}

/** The first color no group has, else the one after the last group's. */
export function nextColor(groups: readonly TabGroup[]): GroupColor {
  const free = GROUP_COLORS.find((color) => !groups.some((group) => group.color === color));
  if (free) return free;
  const last = GROUP_COLORS.indexOf(groups.at(-1)!.color);
  return GROUP_COLORS[(last + 1) % GROUP_COLORS.length];
}

function isEmpty(row: TabRow, id: number): boolean {
  return row.tabs.find((tab) => tab.id === id)?.path === null;
}

/** Add to new group: a new group, with an id no other group has, holding tab `id`. */
export function addToNewGroup(row: TabRow, id: number): TabRow {
  if (isEmpty(row, id)) return row;
  const groupId = Math.max(0, ...row.groups.map((group) => group.id)) + 1;
  const group: TabGroup = { id: groupId, name: '', color: nextColor(row.groups), collapsed: false };
  const old = row.tabs.find((tab) => tab.id === id)?.group ?? null;
  return regroup({ ...row, groups: [...row.groups, group] }, id, groupId, old);
}

/** Add to group ▸ `group`: tab `id` joins it, at the end of its span. */
export function addToGroup(row: TabRow, id: number, group: number): TabRow {
  if (isEmpty(row, id)) return row;
  return regroup(row, id, group, group);
}

/**
 * A worktree's tab `id` joins tab `other` of the same repo: in `other`'s
 * group when it has one, else in a new group named `name` holding both.
 */
export function groupWith(row: TabRow, id: number, other: number, name: string): TabRow {
  const group = row.tabs.find((tab) => tab.id === other)?.group ?? null;
  if (group !== null) return addToGroup(row, id, group);
  const grouped = addToNewGroup(row, other);
  const made = grouped.tabs.find((tab) => tab.id === other)?.group ?? null;
  if (made === null) return row;
  return addToGroup(editGroup(grouped, made, { name }), id, made);
}

/** Remove from group: tab `id` leaves its group, to just after it. */
export function removeFromGroup(row: TabRow, id: number): TabRow {
  const old = row.tabs.find((tab) => tab.id === id)?.group ?? null;
  return old === null ? row : regroup(row, id, null, old);
}

/** Ungroup: the group goes, its tabs stay where they are. */
export function ungroup(row: TabRow, id: number): TabRow {
  return {
    ...row,
    tabs: row.tabs.map((tab) => (tab.group === id ? { ...tab, group: null } : tab)),
    groups: row.groups.filter((group) => group.id !== id),
  };
}

/** Renames or recolors group `id`. */
export function editGroup(
  row: TabRow,
  id: number,
  change: Partial<Pick<TabGroup, 'name' | 'color'>>,
): TabRow {
  return {
    ...row,
    groups: row.groups.map((group) => (group.id === id ? { ...group, ...change } : group)),
  };
}

/**
 * Drops tab `id` at `index` of the row without it: dropped inside a group's
 * span it joins that group, at the edge of its own group it stays in it,
 * anywhere else it is in none. `into` decides instead: a group (dropped just
 * after its chip, the tab joins it at its start) or `null` (dragged past its
 * group's end, the tab leaves it). An empty tab never lands in a group.
 */
export function moveTab(row: TabRow, id: number, index: number, into?: number | null): TabRow {
  const tab = row.tabs.find((tab) => tab.id === id);
  if (!tab) return row;
  const tabs = row.tabs.filter((other) => other.id !== id);
  const left = tabs[index - 1]?.group ?? null;
  const right = tabs[index]?.group ?? null;
  const inside = into !== undefined ? into : left !== null && left === right ? left : null;
  if (inside !== null && tab.path === null) return row;
  const edge =
    into === undefined && tab.group !== null && (left === tab.group || right === tab.group);
  const group = inside ?? (edge ? tab.group : null);
  tabs.splice(index, 0, { ...tab, group });
  return dropEmptyGroups({ ...row, tabs });
}

/**
 * Drops group `id`'s tabs, as one block, at `index` of the row without
 * them. An index inside another group lands the block after that group.
 */
export function moveGroup(row: TabRow, id: number, index: number): TabRow {
  const block = row.tabs.filter((tab) => tab.group === id);
  if (block.length === 0) return row;
  const tabs = row.tabs.filter((tab) => tab.group !== id);
  let at = Math.max(0, Math.min(index, tabs.length));
  const inside = tabs[at - 1]?.group ?? null;
  while (inside !== null && tabs[at]?.group === inside) at++;
  tabs.splice(at, 0, ...block);
  return { ...row, tabs };
}

/**
 * A saved row made whole (an empty tab `newId` when none): a group's tabs
 * gathered after its first one, unknown groups and grouped empty tabs
 * dropped, the shown tab existing and visible.
 */
export function normalize(saved: TabRow, newId: number): TabRow {
  const known = new Set(saved.groups.map((group) => group.id));
  const cleaned = saved.tabs.map((tab) => ({
    ...tab,
    group: tab.path !== null && tab.group !== null && known.has(tab.group) ? tab.group : null,
  }));
  const tabs: Tab[] = [];
  for (const tab of cleaned) {
    if (tabs.includes(tab)) continue;
    if (tab.group === null) tabs.push(tab);
    else tabs.push(...cleaned.filter((other) => other.group === tab.group));
  }
  if (tabs.length === 0) return { tabs: [emptyTab(newId)], groups: [], shown: newId };
  const shown = tabs.find((tab) => tab.id === saved.shown) ?? tabs[0];
  const groups = saved.groups.map((group) =>
    group.id === shown.group ? { ...group, collapsed: false } : group,
  );
  return dropEmptyGroups({ tabs, groups, shown: shown.id });
}
