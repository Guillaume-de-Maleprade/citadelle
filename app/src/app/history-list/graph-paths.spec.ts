import { GraphRow } from './lane-layout';
import { LANE_CAP, rowGraph } from './graph-paths';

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
    expect(graph.strokes).toEqual([
      { d: 'M8 0V22M8 22V44', color: 0, dashed: false },
      { d: 'M20 0C20 11 8 11 8 22', color: 3, dashed: false },
    ]);
    expect(graph.fades).toEqual([]);
    expect(graph.dot).toEqual({ x: 8, color: 0, merge: false });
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
    expect(graph.strokes).toEqual([{ d: 'M56 0V22', color: 4, dashed: false }]);
    expect(graph.fades).toEqual([{ d: 'M68 0C68 11 92 11 92 22', color: 5, dashed: false }]);
  });

  it('takes the width it is given, as wide as the widest row when fixed', () => {
    expect(rowGraph(row({}), 1).width).toBe(16);
    expect(rowGraph(row({}), 4).width).toBe(52);
    expect(rowGraph(row({ merge: true }), 1).dot).toEqual({ x: 8, color: 0, merge: true });
  });

  it('marks the dot of a merge that collapses, collapsed or expanded', () => {
    expect(rowGraph(row({ merge: true, collapse: 'collapsed' }), 1).dot).toEqual({
      x: 8,
      color: 0,
      merge: true,
      collapse: 'collapsed',
    });
  });
});
