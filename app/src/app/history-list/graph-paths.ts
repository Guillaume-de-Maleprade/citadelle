import { Edge, GraphRow } from './lane-layout';

/** Lanes drawn at most; the edges of lanes beyond fade out at the column's edge (spec §14). */
export const LANE_CAP = 6;
/** Horizontal distance between two lanes, in pixels. */
const LANE_WIDTH = 12;
/**
 * Lane 0's centre from the column's left edge. Lane centres sit on half
 * pixels, so a 1 px line and a 9 px dot (odd widths) share one exact centre
 * and both fill whole pixels (#135).
 */
const FIRST_LANE = 8.5;
/** The column is this much wider than its lanes. */
const EDGE_PAD = 4;
/**
 * The height a row's drawing is made at. The SVG stretches it to the graph
 * column, so this is its default height: the whole row (`--row`, 61 px; rows
 * have no border). No stretch unless a snippet changes it; strokes never scale.
 */
export const ROW_UNITS = 61;
/** The dot's centre: odd, so on a half pixel like the lanes; `.dot` sits at 50% too. */
const MID = ROW_UNITS / 2;

/** Every edge of one colour and style, as one SVG path. */
export interface Stroke {
  d: string;
  /** The same edges reaching past the row's top and bottom, for the blurred
   *  glow under them: clipped at the row's edge, it meets the next row's
   *  glow at full strength instead of fading out. */
  glow: string;
  color: number;
  dashed: boolean;
}

/** How far a glow path reaches past its row, in drawing units. */
const GLOW_REACH = 8;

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
  /** Each drawn lane's colour, by lane, for the lane under the mouse. */
  laneColors: (number | undefined)[];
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
  const laneColors: (number | undefined)[] = [];
  if (row.lane < LANE_CAP) laneColors[row.lane] = row.color;
  for (const edge of row.edges)
    if (edge.from === edge.to && edge.from < LANE_CAP) laneColors[edge.from] ??= edge.color;
  for (const edge of row.edges) {
    const inside = edge.from < LANE_CAP && edge.to < LANE_CAP;
    if (!inside && edge.from >= LANE_CAP && edge.to >= LANE_CAP) continue;
    const group = inside ? strokes : fades;
    const key = `${edge.color}${edge.dashed ? '~' : ''}`;
    const stroke = group.get(key) ?? { d: '', glow: '', color: edge.color, dashed: !!edge.dashed };
    stroke.d += path(edge);
    stroke.glow += path(edge, GLOW_REACH);
    if (inside) for (const lane of [edge.from, edge.to]) laneColors[lane] ??= edge.color;
    group.set(key, stroke);
  }
  const width = graphWidth(columns);
  return {
    width,
    viewBox: `0 0 ${width} ${ROW_UNITS}`,
    color: row.color,
    strokes: [...strokes.values()],
    fades: [...fades.values()],
    laneColors,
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

/** The lane under `x`, a pixel offset in the graph column. */
export const laneAt = (x: number) => Math.max(0, Math.round((x - FIRST_LANE) / LANE_WIDTH));

/** One edge; `reach` extends it past the row's top and bottom edges. */
function path({ half, from, to }: Edge, reach = 0): string {
  const top = half === 'top' ? 0 : MID;
  const bottom = half === 'top' ? MID : ROW_UNITS;
  const [x1, x2] = [laneX(from), laneX(to)];
  const start = top === 0 && reach ? `M${x1} ${-reach}V0` : `M${x1} ${top}`;
  const end = bottom === ROW_UNITS && reach ? `V${ROW_UNITS + reach}` : '';
  if (x1 === x2) return `${start}V${bottom}${end}`;
  const bend = (top + bottom) / 2;
  return `${start}C${x1} ${bend} ${x2} ${bend} ${x2} ${bottom}${end}`;
}
