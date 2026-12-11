import { GraphRow } from './lane-layout';
import {
  LANE_CAP,
  Stroke,
  laneAt,
  lanesIn,
  rowGraph,
  workingPath,
  workingViewBox,
} from './graph-paths';

/** The crisp strokes alone, without their glow paths. */
const crisp = (strokes: Stroke[]) => strokes.map(({ glow: _, ...stroke }) => stroke);

const row = (fields: Partial<GraphRow>): GraphRow => ({
  lane: 0,
  color: 0,
  merge: false,
  edges: [],
  width: 1,
  ...fields,
});

describe('drawing a graph row', () => {
  it('draws lines passing through, curves into the dot and one path per colour', () => {
    const graph = rowGraph(
      row({
        lane: 0,
        width: 2,
        edges: [
          { half: 'top', from: 0, to: 0, color: 0 },
          { half: 'top', from: 1, to: 0, color: 3 },
          { half: 'bottom', from: 0, to: 0, color: 0 },
        ],
      }),
      2,
    );

    expect(graph.width).toBe(28);
    expect(crisp(graph.strokes)).toEqual([
      { d: 'M8.5 0V30.5M8.5 30.5V61', color: 0, dashed: false },
      { d: 'M20.5 0C20.5 15.25 8.5 15.25 8.5 30.5', color: 3, dashed: false },
    ]);
    expect(graph.fades).toEqual([]);
    expect(graph.dot).toEqual({ x: 8.5, color: 0, merge: false });
  });

  it('reaches the glow past the row, so it meets the next row at full strength (#135)', () => {
    const graph = rowGraph(
      row({
        width: 2,
        edges: [
          { half: 'top', from: 1, to: 0, color: 3 },
          { half: 'bottom', from: 0, to: 0, color: 0 },
        ],
      }),
      2,
    );

    expect(graph.strokes.map((stroke) => stroke.glow)).toEqual([
      'M20.5 -8V0C20.5 15.25 8.5 15.25 8.5 30.5',
      'M8.5 30.5V61V69',
    ]);
    expect(graph.laneColors).toEqual([0, 3]);
    expect([laneAt(3), laneAt(14), laneAt(15), laneAt(26)]).toEqual([0, 0, 1, 1]);
  });

  it('keeps dashed lines apart from solid ones of the same colour', () => {
    const graph = rowGraph(
      row({
        edges: [
          { half: 'top', from: 0, to: 0, color: 0, dashed: true },
          { half: 'bottom', from: 0, to: 0, color: 0 },
        ],
      }),
      1,
    );

    expect(graph.strokes.map((s) => s.dashed)).toEqual([true, false]);
  });

  it(`draws at most ${LANE_CAP} lanes and fades the edges leaving them out`, () => {
    const graph = rowGraph(
      row({
        lane: 7,
        color: 2,
        width: 8,
        edges: [
          { half: 'top', from: 4, to: 4, color: 4 },
          { half: 'top', from: 5, to: 7, color: 5 },
          { half: 'bottom', from: 7, to: 7, color: 2 },
        ],
      }),
      8,
    );

    expect(graph.width).toBe(4 + LANE_CAP * 12);
    expect(graph.dot).toBeNull();
    expect(crisp(graph.strokes)).toEqual([{ d: 'M56.5 0V30.5', color: 4, dashed: false }]);
    expect(crisp(graph.fades)).toEqual([
      { d: 'M68.5 0C68.5 15.25 92.5 15.25 92.5 30.5', color: 5, dashed: false },
    ]);
  });

  it('takes the width it is given, as wide as the widest row when fixed', () => {
    expect(rowGraph(row({}), 1).width).toBe(16);
    expect(rowGraph(row({}), 4).width).toBe(52);
    expect(rowGraph(row({ merge: true }), 1).dot).toEqual({ x: 8.5, color: 0, merge: true });
  });

  it('marks the dot of a merge that collapses, collapsed or expanded', () => {
    expect(rowGraph(row({ merge: true, collapse: 'collapsed' }), 1).dot).toEqual({
      x: 8.5,
      color: 0,
      merge: true,
      collapse: 'collapsed',
    });
  });

  it('draws a table row at the column width and row height it is given (#230)', () => {
    const graph = rowGraph(
      row({
        lane: 1,
        color: 1,
        width: 9,
        edges: [
          { half: 'top', from: 1, to: 1, color: 1 },
          { half: 'bottom', from: 7, to: 8, color: 7 },
        ],
      }),
      lanesIn(90),
      { cap: lanesIn(90), width: 90, height: 25 },
    );

    expect(lanesIn(90)).toBe(7);
    expect(graph.width).toBe(90);
    expect(graph.viewBox).toBe('0 0 90 25');
    expect(crisp(graph.strokes)).toEqual([{ d: 'M20.5 0V12.5', color: 1, dashed: false }]);
    expect(graph.fades).toEqual([]);
    expect(graph.dot).toEqual({ x: 20.5, color: 1, merge: false });
  });

  it('fades the lanes past a narrow table column, and shows them once it widens', () => {
    const edges = [{ half: 'top' as const, from: 2, to: 3, color: 2 }];
    const narrow = rowGraph(row({ lane: 3, width: 4, edges }), 2, { cap: 2, width: 30 });
    const wide = rowGraph(row({ lane: 3, width: 4, edges }), 4, { cap: 4, width: 60 });

    expect([narrow.dot, narrow.strokes.length, narrow.fades.length]).toEqual([null, 0, 0]);
    expect([wide.dot?.x, wide.strokes.length]).toEqual([44.5, 1]);
    expect(lanesIn(10)).toBe(1);
  });

  it("draws the working-directory row's dashed line at the row height", () => {
    expect(workingViewBox(25)).toBe('0 0 16 25');
    expect(workingPath(25)).toBe('M8.5 12.5V25');
  });
});
