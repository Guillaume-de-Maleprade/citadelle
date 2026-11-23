import {
  Edge,
  GraphRow,
  LaneCommit,
  MainLine,
  extendLayout,
  layoutCommits,
  startLayout,
} from './lane-layout';

const c = (sha: string, parents: string[] = [], head = false): LaneCommit => ({
  sha,
  parents,
  head,
});

function layout(commits: LaneCommit[], main: MainLine = 'first'): GraphRow[] {
  return layoutCommits(startLayout(main), commits).rows;
}

/** A row's edges as `half:from>to/colour`, sorted, dashed ones marked `~`. */
const edges = (row: GraphRow) =>
  row.edges.map((e: Edge) => `${e.half}:${e.from}>${e.to}/${e.color}${e.dashed ? '~' : ''}`).sort();

describe('lane layout', () => {
  it('keeps a linear history on lane 0, one line through every dot', () => {
    const rows = layout([c('C', ['B']), c('B', ['A']), c('A')]);

    expect(rows.map((r) => [r.lane, r.color, r.merge, r.width])).toEqual([
      [0, 0, false, 1],
      [0, 0, false, 1],
      [0, 0, false, 1],
    ]);
    expect(rows.map(edges)).toEqual([
      ['bottom:0>0/0'],
      ['bottom:0>0/0', 'top:0>0/0'],
      ['top:0>0/0'],
    ]);
  });

  it('opens a lane for a merge’s second parent and closes it where the side branch forked', () => {
    // M merges S into B; both forked from A.
    const rows = layout([c('M', ['B', 'S']), c('S', ['A']), c('B', ['A']), c('A')]);

    expect(rows.map((r) => [r.lane, r.color, r.merge])).toEqual([
      [0, 0, true],
      [1, 1, false],
      [0, 0, false],
      [0, 0, false],
    ]);
    expect(rows.map(edges)).toEqual([
      ['bottom:0>0/0', 'bottom:0>1/1'],
      ['bottom:0>0/0', 'bottom:1>1/1', 'top:0>0/0', 'top:1>1/1'],
      ['bottom:0>0/0', 'bottom:1>1/1', 'top:0>0/0', 'top:1>1/1'],
      ['top:0>0/0', 'top:1>0/1'],
    ]);
    expect(rows.map((r) => r.width)).toEqual([2, 2, 2, 2]);
  });

  it('gives each parent of an octopus merge its own lane and colour', () => {
    const rows = layout([
      c('M', ['A', 'B', 'C']),
      c('C', ['R']),
      c('B', ['R']),
      c('A', ['R']),
      c('R'),
    ]);

    expect(edges(rows[0])).toEqual(['bottom:0>0/0', 'bottom:0>1/1', 'bottom:0>2/2']);
    expect(rows.map((r) => r.lane)).toEqual([0, 2, 1, 0, 0]);
    expect(edges(rows[4])).toEqual(['top:0>0/0', 'top:1>0/1', 'top:2>0/2']);
    expect(rows.map((r) => r.width)).toEqual([3, 3, 3, 3, 3]);
  });

  it('lets a branch that never merges end where it forked', () => {
    // All branches: the feature tip F comes first, HEAD's H next, both on B.
    const rows = layout([c('F', ['B']), c('H', ['B'], true), c('B', ['A']), c('A')], 'head');

    expect(rows.map((r) => [r.lane, r.color])).toEqual([
      [1, 1],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    expect(edges(rows[2])).toEqual(['bottom:0>0/0', 'top:0>0/0', 'top:1>0/1']);
    expect(rows.map((r) => r.width)).toEqual([2, 2, 2, 1]);
  });

  it('keeps HEAD’s first-parent chain on lane 0, dashed above HEAD up to the working directory', () => {
    // F is a branch built on HEAD; X, on HEAD's chain, is also a merge's second parent.
    const rows = layout(
      [
        c('F', ['H']),
        c('H', ['G'], true),
        c('Y', ['W', 'X']),
        c('G', ['X']),
        c('W', ['X']),
        c('X'),
      ],
      'head',
    );

    expect(edges(rows[0])).toEqual(['bottom:0>0/0~', 'bottom:1>1/1', 'top:0>0/0~']);
    expect(rows[1].lane).toBe(0);
    expect(edges(rows[1])).toEqual(['bottom:0>0/0', 'top:0>0/0~', 'top:1>0/1']);
    expect(rows[3].lane).toBe(0);
    expect(rows[5].lane).toBe(0);
    expect(rows[5].color).toBe(0);
  });

  it('starts HEAD’s row with a dashed line from the working directory in the HEAD scope', () => {
    const rows = layout([c('B', ['A'], true), c('A')], 'head');

    expect(edges(rows[0])).toEqual(['bottom:0>0/0', 'top:0>0/0~']);
  });

  it('continues across a page boundary inside a branch exactly as in one pass', () => {
    const commits = [
      c('M', ['B', 'S2'], true),
      c('S2', ['S1']),
      c('S1', ['A']),
      c('B', ['A']),
      c('A', ['R']),
      c('R'),
    ];
    const first = layoutCommits(startLayout('head'), commits.slice(0, 2));
    const second = layoutCommits(first.state, commits.slice(2));

    expect([...first.rows, ...second.rows]).toEqual(layout(commits, 'head'));
    expect(second.rows[0].lane).toBe(1);
  });

  it('gives new lanes the next colour in turn, never lane 0’s', () => {
    const tips = 'abcdefghi'.split('').map((sha) => c(sha, ['R']));
    const rows = layout([c('H', ['R'], true), ...tips, c('R')], 'head');

    expect(rows.slice(1, 10).map((r) => r.color)).toEqual([1, 2, 3, 4, 5, 6, 7, 1, 2]);
  });

  it('leaves the given state untouched', () => {
    const state = startLayout('head');
    const copy = structuredClone(state);
    layoutCommits(state, [c('B', ['A'], true)]);

    expect(state).toEqual(copy);
  });
});

describe('extending a layout as pages load', () => {
  const commits = [c('M', ['B', 'S'], true), c('S', ['A']), c('B', ['A']), c('A')];

  it('lays out only the new page, continuing the rows already there', () => {
    const first = extendLayout(null, commits.slice(0, 2), 'head');
    const both = extendLayout(first, commits, 'head');

    expect(both.rows).toEqual(layout(commits, 'head'));
    expect(both.rows[0]).toBe(first.rows[0]);
  });

  it('keeps the rows of a list read anew with the same commits, and starts again for a new main line', () => {
    const first = extendLayout(null, commits, 'head');
    const reread = extendLayout(
      first,
      commits.map((commit) => ({ ...commit, parents: [...commit.parents] })),
      'head',
    );
    const branch = extendLayout(first, commits, 'first');

    expect(reread.rows[0]).toBe(first.rows[0]);
    expect(branch.rows).toEqual(layout(commits, 'first'));
  });

  it('lays out again from a change in the middle, keeping the rows well above it', () => {
    // A long line of history, then a merge expanding near its end inserts its side.
    const line = Array.from({ length: 200 }, (_, i) => c(`C${i}`, [`C${i + 1}`]));
    const merge = c('C150', ['C151'], false);
    const before = [
      ...line.slice(0, 150),
      { ...merge, collapse: 'collapsed' as const },
      ...line.slice(151),
    ];
    const after = [
      ...line.slice(0, 150),
      { ...merge, parents: ['C151', 'S'], collapse: 'expanded' as const },
      c('S', ['C151']),
      ...line.slice(151),
    ];

    const first = extendLayout(null, before, 'first');
    const expanded = extendLayout(first, after, 'first');

    expect(expanded.rows).toEqual(layout(after, 'first'));
    expect(expanded.rows[0]).toBe(first.rows[0]);
    expect(expanded.rows[100]).toBe(first.rows[100]);
    expect(expanded.rows[150].collapse).toBe('expanded');
    expect(first.rows[150]).toMatchObject({ merge: true, collapse: 'collapsed' });
  });
});
