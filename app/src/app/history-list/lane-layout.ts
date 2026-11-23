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
}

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
    return { lane, color: colors[lane], merge: commit.parents.length > 1, edges, width };
  });

  return { rows, state: { lanes, colors, nextColor, waiting } };
}

/** Laid-out commits, kept so the next page only lays out what it adds. */
export interface Layout {
  readonly main: MainLine;
  readonly commits: readonly LaneCommit[];
  readonly rows: readonly GraphRow[];
  readonly state: LaneState;
}

/**
 * The layout of `commits`, reusing `previous` when they only add commits
 * after its own (a new page); otherwise laid out from the start.
 */
export function extendLayout(
  previous: Layout | null,
  commits: readonly LaneCommit[],
  main: MainLine,
): Layout {
  const known = previous?.commits ?? [];
  const extends_ =
    previous !== null &&
    previous.main === main &&
    known.length <= commits.length &&
    (known.length === 0 || (commits[0] === known[0] && commits[known.length - 1] === known.at(-1)));
  const base = extends_ ? previous : { main, commits: [], rows: [], state: startLayout(main) };
  const added = layoutCommits(base.state, commits.slice(base.commits.length));
  return { main, commits, rows: [...base.rows, ...added.rows], state: added.state };
}
