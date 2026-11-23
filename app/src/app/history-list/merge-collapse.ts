import { Commit, SideChain } from '../commands/commands';
import { LaneCommit } from './lane-layout';

export type { SideChain } from '../commands/commands';

/**
 * Merge collapse (spec §14). Collapsed pages list the scope's history along
 * first parents only, so every merge starts collapsed: the commits its later
 * parents brought in are hidden. Expanding a merge inserts its side chains
 * under it, one level: merges inside them stay collapsed until expanded on
 * their own. Pure: the rows follow from the loaded pages and the open merges.
 */

/** The expanded merges, by SHA, with their side chains as read when each first expanded. */
export type OpenMerges = ReadonlyMap<string, readonly SideChain[]>;

/** The history list's rows, and what the graph lays out for each. */
export interface VisibleHistory {
  readonly commits: readonly Commit[];
  /**
   * One per row. A collapsed merge keeps its first parent alone; a side's
   * last commit, whose own parent is hidden, joins where the side meets.
   * A commit drawn as git gave it is its own row.
   */
  readonly lanes: readonly LaneCommit[];
}

export function openMerge(
  open: OpenMerges,
  merge: string,
  sides: readonly SideChain[],
): OpenMerges {
  return new Map(open).set(merge, sides);
}

/** Collapses `merge` and every merge shown inside it, so expanding it again opens one level. */
export function closeMerge(pages: readonly Commit[], open: OpenMerges, merge: string): OpenMerges {
  const inside = shownInside(pages, open, merge);
  const next = new Map(open);
  next.delete(merge);
  for (const sha of inside) next.delete(sha);
  return next;
}

/** The commits shown under expanded `merge`, nested sides included. */
export function shownInside(
  pages: readonly Commit[],
  open: OpenMerges,
  merge: string,
): Set<string> {
  return walk(pages, open).inside.get(merge) ?? new Set();
}

export function visibleHistory(pages: readonly Commit[], open: OpenMerges): VisibleHistory {
  const { commits, lanes } = walk(pages, open);
  return { commits, lanes };
}

/**
 * One pass over the pages, each expanded merge's sides emitted under it.
 * A side commit a page lists shows there instead (a branch continued after
 * its merge), and each commit shows once.
 */
function walk(pages: readonly Commit[], open: OpenMerges) {
  const listed = new Set(pages.map((commit) => commit.sha));
  const shown = new Set<string>();
  /** Side commits waiting to be emitted under the merge being emitted. */
  const pending = new Set<string>();
  const commits: Commit[] = [];
  const lanes: LaneCommit[] = [];
  /** Each expanded merge's rows, nested ones included. */
  const inside = new Map<string, Set<string>>();
  /** The merges whose sides are being emitted, outermost first. */
  const within: string[] = [];

  /** Shows further down: listed on a page, or in a side still to come. */
  const below = (sha: string) => !shown.has(sha) && (listed.has(sha) || pending.has(sha));

  /**
   * `join`: where the side being emitted meets its merge's first-parent
   * chain; `undefined` for a page's own row.
   */
  const emit = (commit: Commit, join?: string | null): void => {
    shown.add(commit.sha);
    commits.push(commit);
    for (const merge of within) inside.get(merge)!.add(commit.sha);
    const [first, ...later] = commit.parents;
    const firstLane =
      first === undefined || join === undefined || below(first) ? first : (join ?? undefined);
    const lane = (parents: string[], collapse?: LaneCommit['collapse']): LaneCommit => ({
      sha: commit.sha,
      parents,
      head: commit.head,
      ...(collapse && { collapse }),
    });
    const sides = later.length ? open.get(commit.sha) : undefined;
    if (later.length && !sides) {
      lanes.push(lane(firstLane === undefined ? [] : [firstLane], 'collapsed'));
      return;
    }
    if (!sides) {
      lanes.push(join === undefined ? commit : lane(firstLane === undefined ? [] : [firstLane]));
      return;
    }
    const chains = sides.map((side) => {
      const rows = side.commits.filter(
        (row) => !listed.has(row.sha) && !shown.has(row.sha) && !pending.has(row.sha),
      );
      for (const row of rows) pending.add(row.sha);
      // Where the side joins: its meeting point, or, when that is hidden
      // inside an outer side, where the outer side joins.
      const meets =
        side.meets !== null && (join === undefined || below(side.meets)) ? side.meets : join;
      return { rows, join: meets ?? null };
    });
    const shownSides = later.filter(below);
    lanes.push(lane(firstLane === undefined ? shownSides : [firstLane, ...shownSides], 'expanded'));
    inside.set(commit.sha, new Set());
    within.push(commit.sha);
    for (const chain of chains) {
      for (const row of chain.rows) {
        pending.delete(row.sha);
        emit(row, chain.join);
      }
    }
    within.pop();
  };

  for (const commit of pages) if (!shown.has(commit.sha)) emit(commit);
  return { commits, lanes, inside };
}
