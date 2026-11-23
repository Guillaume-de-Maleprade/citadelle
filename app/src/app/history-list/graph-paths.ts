import { Edge, GraphRow } from './lane-layout';

/** Lanes drawn at most; the edges of lanes beyond fade out at the column's edge (spec §14). */
export const LANE_CAP = 6;
/** Horizontal distance between two lanes, in pixels. */
const LANE_WIDTH = 12;
/** Lane 0's centre from the column's left edge. */
const FIRST_LANE = 8;
/** The column is this much wider than its lanes. */
const EDGE_PAD = 4;
/**
 * The height a row's drawing is made at. The SVG stretches it to the row
 * (`--row`), so this is the default row height: no stretch unless a snippet
 * changes it, and strokes never scale.
 */
export const ROW_UNITS = 44;
const MID = ROW_UNITS / 2;

/** Every edge of one colour and style, as one SVG path. */
export interface Stroke {
  d: string;
  color: number;
  dashed: boolean;
}

/** A row's graph, ready to draw. */
export interface RowGraph {
  /** The column's width in pixels. */
  width: number;
  /** The SVG's drawing area: the column's width by `ROW_UNITS`. */
  viewBox: string;
  /** The commit's lane colour, which its local branch chips take too. */
  color: number;
  strokes: Stroke[];
  /** Edges to or from lanes past the cap, drawn faded out. */
  fades: Stroke[];
  /** `null` when the commit's lane is past the cap. */
  dot: { x: number; color: number; merge: boolean; collapse?: GraphRow['collapse'] } | null;
}

export const laneX = (lane: number) => FIRST_LANE + lane * LANE_WIDTH;

/** A lane colour's CSS value: `--lane-0` to `--lane-7`, themable and snippet-overridable. */
export const laneColor = (color: number) => `var(--lane-${color})`;

/** The working-directory row's drawing area, one lane wide. */
export const WORKING_VIEW_BOX = `0 0 ${EDGE_PAD + LANE_WIDTH} ${ROW_UNITS}`;
/** Its dashed line, from its square down to HEAD's row. */
export const WORKING_PATH = `M${FIRST_LANE} ${MID}V${ROW_UNITS}`;

/** The column width for this many lanes, capped. */
export const graphWidth = (lanes: number) =>
  EDGE_PAD + Math.min(Math.max(lanes, 1), LANE_CAP) * LANE_WIDTH;

/** One row's drawing, in a column `columns` lanes wide (capped at `LANE_CAP`). */
export function rowGraph(row: GraphRow, columns: number): RowGraph {
  const strokes = new Map<string, Stroke>();
  const fades = new Map<string, Stroke>();
  for (const edge of row.edges) {
    const inside = edge.from < LANE_CAP && edge.to < LANE_CAP;
    if (!inside && edge.from >= LANE_CAP && edge.to >= LANE_CAP) continue;
    const group = inside ? strokes : fades;
    const key = `${edge.color}${edge.dashed ? '~' : ''}`;
    const stroke = group.get(key) ?? { d: '', color: edge.color, dashed: !!edge.dashed };
    stroke.d += path(edge);
    group.set(key, stroke);
  }
  const width = graphWidth(columns);
  return {
    width,
    viewBox: `0 0 ${width} ${ROW_UNITS}`,
    color: row.color,
    strokes: [...strokes.values()],
    fades: [...fades.values()],
    dot:
      row.lane < LANE_CAP
        ? {
            x: laneX(row.lane),
            color: row.color,
            merge: row.merge,
            ...(row.collapse && { collapse: row.collapse }),
          }
        : null,
  };
}

function path({ half, from, to }: Edge): string {
  const top = half === 'top' ? 0 : MID;
  const bottom = top + MID;
  const [x1, x2] = [laneX(from), laneX(to)];
  if (x1 === x2) return `M${x1} ${top}V${bottom}`;
  const bend = top + MID / 2;
  return `M${x1} ${top}C${x1} ${bend} ${x2} ${bend} ${x2} ${bottom}`;
}
