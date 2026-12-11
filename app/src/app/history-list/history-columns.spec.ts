import { columnWidth, tableColumns } from './history-columns';

describe('table history columns', () => {
  it('lists the five columns in their fixed order, at their default widths', () => {
    expect(tableColumns({}, true).map(({ name, width }) => [name, width])).toEqual([
      ['graph', 76],
      ['description', 360],
      ['author', 140],
      ['date', 130],
      ['commit', 72],
    ]);
  });

  it('takes the saved widths, kept at or above each minimum', () => {
    const columns = tableColumns({ author: 200, commit: 5, graph: 3 }, true);

    expect(columns.map((column) => column.width)).toEqual([16, 360, 200, 130, 60]);
    expect(columnWidth('description', 10)).toBe(120);
  });

  it('drops the Graph column while the commit graph is off', () => {
    expect(tableColumns({}, false).map((column) => column.label)).toEqual([
      'Description',
      'Author',
      'Date',
      'Commit',
    ]);
  });
});
