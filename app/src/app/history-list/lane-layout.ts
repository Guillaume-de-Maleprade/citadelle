/**
 * The commit graph's lanes (spec §14): commits with their parents in, in
 * topological order, and for each row its lane, its dot and the edges drawn
 * through it. Pure: the state a page ends with starts the next page, so the
 * graph continues across pages, and a caller can lay out again from any
 * state it kept (merge collapse re-runs it from a merge).
 */

/** What the layout reads of a commit. */
export interface LaneCommit {
  sha: string;
  /** First parent first; none for a root commit. */
  parents: readonly string[];
  /** HEAD points to this commit. */
  head: boolean;
  /**
   * A merge with merge collapse on (spec §14): `collapsed` keeps its first
   * parent alone in `parents`, `expanded` its shown sides too.
   */
  collapse?: MergeState;
}

/** Whether a merge shows the commits its later parents brought in (spec §14). */
export type MergeState = 'collapsed' | 'expanded';

/**
 * Whose first-parent chain owns lane 0: HEAD's (the HEAD and All branches
 * scopes; lane 0 waits for HEAD, dashed from the working directory), or the
 * first commit's (a viewed branch: its tip).
 */
export type MainLine = 'head' | 'first';

/** The lanes between two rows, carried from one row, and page, to the next. */
export interface LaneState {
  /** The SHA each lane waits for, `null` where a lane is free. */
  readonly lanes: readonly (string | null)[];
  /** The colour index of each lane. */
  readonly colors: readonly number[];
  /** The colour the next lane to open takes, 1 to 7. */
  readonly nextColor: number;
  /** Lane 0 is still waiting for its first commit; `null` once it came. */
  readonly waiting: MainLine | null;
}

/** One line in a row: in its top half (from the row above into the dot's height) or bottom half. */
export interface Edge {
  half: 'top' | 'bottom';
  /** The lane at the half's top. */
  from: number;
  /** The lane at the half's bottom. */
  to: number;
  color: number;
  /** Lane 0 above HEAD, leading down from the working directory. */
  dashed?: true;
}

/** One commit's slice of the graph. */
export interface GraphRow {
  lane: number;
  color: number;
  /** Two or more parents: drawn as a ring. */
  merge: boolean;
  /** A merge that collapses: a ring with a dash while collapsed, toggled from its dot. */
  collapse?: MergeState;
  edges: Edge[];
  /** Lanes the row spans, its dot and every edge included. */
  width: number;
}

/** The colours lanes other than lane 0 cycle through: `--lane-1` to `--lane-7`. */
const OTHER_COLORS = 7;

export function startLayout(main: MainLine): LaneState {
  return { lanes: [], colors: [], nextColor: 1, waiting: main };
}

/** Lays out `commits` after `state`; returns their rows and the state after the last one. */
export function layoutCommits(
  state: LaneState,
  commits: readonly LaneCommit[],
): { rows: GraphRow[]; state: LaneState } {
  const lanes = [...state.lanes];
  const colors = [...state.colors];
  let nextColor = state.nextColor;
  let waiting = state.waiting;

  /** Opens a lane for `sha`: the first free one after lane 0, which only the main line takes. */
  const open = (sha: string): number => {
    if (lanes.length === 0) {
      lanes.push(null);
      colors.push(0);
    }
    let lane = lanes.indexOf(null, 1);
    if (lane === -1) lane = Math.max(lanes.length, 1);
    lanes[lane] = sha;
    colors[lane] = nextColor;
    nextColor = (nextColor % OTHER_COLORS) + 1;
    return lane;
  };

  const rows = commits.map((commit): GraphRow => {
    const before = [...lanes];
    const beforeColors = [...colors];
    const dashedAbove = waiting === 'head';
    const main = waiting === 'first' || (waiting === 'head' && commit.head);
    let lane = main ? 0 : lanes.indexOf(commit.sha);
    if (main) {
      waiting = null;
      lanes[0] = commit.sha;
      colors[0] = 0;
    } else if (lane === -1) {
      lane = open(commit.sha);
    }

    const edges: Edge[] = [];
    before.forEach((sha, i) => {
      if (sha === null || sha === undefined) return;
      edges.push({
        half: 'top',
        from: i,
        to: sha === commit.sha ? lane : i,
        color: beforeColors[i],
      });
    });
    if (dashedAbove) {
      edges.push({ half: 'top', from: 0, to: 0, color: 0, dashed: true });
      if (!main) edges.push({ half: 'bottom', from: 0, to: 0, color: 0, dashed: true });
    }

    lanes.forEach((sha, i) => {
      if (i !== lane && sha === commit.sha) lanes[i] = null;
    });
    lanes[lane] = commit.parents[0] ?? null;
    const parentLanes = new Set([lane]);
    for (const parent of commit.parents.slice(1)) {
      const found = lanes.indexOf(parent);
      parentLanes.add(found === -1 ? open(parent) : found);
    }
    while (lanes.length > 1 && lanes.at(-1) === null) lanes.pop();

    lanes.forEach((sha, j) => {
      if (sha === null) return;
      if (parentLanes.has(j)) edges.push({ half: 'bottom', from: lane, to: j, color: colors[j] });
      if (j !== lane && before[j] === sha) {
        edges.push({ half: 'bottom', from: j, to: j, color: colors[j] });
      }
    });

    const width = edges.reduce(
      (most, edge) => Math.max(most, edge.from + 1, edge.to + 1),
      lane + 1,
    );
    const merge = commit.collapse !== undefined || commit.parents.length > 1;
    return {
      lane,
      color: colors[lane],
      merge,
      ...(commit.collapse && { collapse: commit.collapse }),
      edges,
      width,
    };
  });

  return { rows, state: { lanes, colors, nextColor, waiting } };
}

/** How many rows apart the layout keeps the state, to lay out again from there. */
const CHECKPOINT_EVERY = 64;

/** Laid-out commits, kept so the next layout only lays out what changed. */
export interface Layout {
  readonly main: MainLine;
  readonly commits: readonly LaneCommit[];
  readonly rows: readonly GraphRow[];
  /**
   * The state before row `row`: at row 0, every `CHECKPOINT_EVERY` rows
   * and after the last row.
   */
  readonly checkpoints: readonly { row: number; state: LaneState }[];
}

/**
 * The layout of `commits`, reusing `previous` up to where they differ: a new
 * page lays out only its own rows, an expanded or collapsed merge (spec §14)
 * from the checkpoint above it. Another main line starts again.
 */
export function extendLayout(
  previous: Layout | null,
  commits: readonly LaneCommit[],
  main: MainLine,
): Layout {
  const known = previous?.main === main ? previous : null;
  let same = 0;
  if (known) {
    const most = Math.min(known.commits.length, commits.length);
    while (same < most && sameLane(known.commits[same], commits[same])) same++;
  }
  const checkpoints = known
    ? known.checkpoints.filter((checkpoint) => checkpoint.row <= same)
    : [{ row: 0, state: startLayout(main) }];
  // Every layout ends on a checkpoint, so a new page continues from its last row.
  let { row, state } = checkpoints.at(-1)!;
  const rows = known ? known.rows.slice(0, row) : [];
  while (row < commits.length) {
    const added = layoutCommits(state, commits.slice(row, row + CHECKPOINT_EVERY));
    rows.push(...added.rows);
    row += added.rows.length;
    state = added.state;
    checkpoints.push({ row, state });
  }
  return { main, commits, rows, checkpoints };
}

function sameLane(a: LaneCommit, b: LaneCommit): boolean {
  return (
    a === b ||
    (a.sha === b.sha &&
      a.head === b.head &&
      a.collapse === b.collapse &&
      a.parents.length === b.parents.length &&
      a.parents.every((parent, i) => parent === b.parents[i]))
  );
}
