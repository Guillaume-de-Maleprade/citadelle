import { Edge, GraphRow } from './lane-layout';

/**
 * Lanes drawn at most in the stacked style; the edges of lanes beyond fade
 * out at the column's edge (spec §14). In the table style the Graph column's
 * width sets the cap instead (#230).
 */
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
/**
 * The drawing's frame: how many lanes show, how wide the column is and how
 * tall the row is. Rows are an odd number of pixels tall, so the dot's centre
 * (`.dot` sits at 50%) is on a half pixel, like the lanes (#135).
 */
export interface Frame {
  /** Lanes drawn at most; `LANE_CAP` by default. */
  cap?: number;
  /** The column's width in pixels; by default as wide as the drawn lanes. */
  width?: number;
  /** The row's height in pixels; `ROW_UNITS` by default. */
  height?: number;
}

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
  /** The SVG's drawing area: the column's width by the row's height. */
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

/** The working-directory row's drawing area, one lane wide, `height` tall. */
export const workingViewBox = (height = ROW_UNITS) => `0 0 ${EDGE_PAD + LANE_WIDTH} ${height}`;
/** Its dashed line, from its square down to HEAD's row. */
export const workingPath = (height = ROW_UNITS) => `M${FIRST_LANE} ${height / 2}V${height}`;

/** The column width for this many lanes, capped. */
export const graphWidth = (lanes: number, cap = LANE_CAP) =>
  EDGE_PAD + Math.min(Math.max(lanes, 1), cap) * LANE_WIDTH;

/** How many lanes fit in a Graph column `width` pixels wide, at least one. */
export const lanesIn = (width: number) => Math.max(1, Math.floor((width - EDGE_PAD) / LANE_WIDTH));

/** One row's drawing, in a column `columns` lanes wide, capped at `frame.cap`. */
export function rowGraph(row: GraphRow, columns: number, frame: Frame = {}): RowGraph {
  const cap = frame.cap ?? LANE_CAP;
  const height = frame.height ?? ROW_UNITS;
  const strokes = new Map<string, Stroke>();
  const fades = new Map<string, Stroke>();
  const laneColors: (number | undefined)[] = [];
  if (row.lane < cap) laneColors[row.lane] = row.color;
  for (const edge of row.edges)
    if (edge.from === edge.to && edge.from < cap) laneColors[edge.from] ??= edge.color;
  for (const edge of row.edges) {
    const inside = edge.from < cap && edge.to < cap;
    if (!inside && edge.from >= cap && edge.to >= cap) continue;
    const group = inside ? strokes : fades;
    const key = `${edge.color}${edge.dashed ? '~' : ''}`;
    const stroke = group.get(key) ?? { d: '', glow: '', color: edge.color, dashed: !!edge.dashed };
    stroke.d += path(edge, height);
    stroke.glow += path(edge, height, GLOW_REACH);
    if (inside) for (const lane of [edge.from, edge.to]) laneColors[lane] ??= edge.color;
    group.set(key, stroke);
  }
  const width = frame.width ?? graphWidth(columns, cap);
  return {
    width,
    viewBox: `0 0 ${width} ${height}`,
    color: row.color,
    strokes: [...strokes.values()],
    fades: [...fades.values()],
    laneColors,
    dot:
      row.lane < cap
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

/** One edge in a row `height` tall; `reach` extends it past the row's top and bottom edges. */
function path({ half, from, to }: Edge, height: number, reach = 0): string {
  const mid = height / 2;
  const top = half === 'top' ? 0 : mid;
  const bottom = half === 'top' ? mid : height;
  const [x1, x2] = [laneX(from), laneX(to)];
  const start = top === 0 && reach ? `M${x1} ${-reach}V0` : `M${x1} ${top}`;
  const end = bottom === height && reach ? `V${height + reach}` : '';
  if (x1 === x2) return `${start}V${bottom}${end}`;
  const bend = (top + bottom) / 2;
  return `${start}C${x1} ${bend} ${x2} ${bend} ${x2} ${bottom}${end}`;
}
