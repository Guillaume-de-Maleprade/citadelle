import { GraphRow } from './lane-layout';
import { LANE_CAP, Stroke, laneAt, rowGraph } from './graph-paths';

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
      { d: 'M8.5 0V21.5M8.5 21.5V43', color: 0, dashed: false },
      { d: 'M20.5 0C20.5 10.75 8.5 10.75 8.5 21.5', color: 3, dashed: false },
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
      'M20.5 -8V0C20.5 10.75 8.5 10.75 8.5 21.5',
      'M8.5 21.5V43V51',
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
    expect(crisp(graph.strokes)).toEqual([{ d: 'M56.5 0V21.5', color: 4, dashed: false }]);
    expect(crisp(graph.fades)).toEqual([
      { d: 'M68.5 0C68.5 10.75 92.5 10.75 92.5 21.5', color: 5, dashed: false },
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
});
