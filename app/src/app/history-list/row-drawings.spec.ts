import { RowDrawings } from './row-drawings';
import { GraphRow } from './lane-layout';

const row = (): GraphRow => ({ lane: 0, color: 0, merge: false, edges: [], width: 1 });

describe('kept row drawings', () => {
  it('widens a kept drawing with the Graph column, and redraws once a lane comes', () => {
    const drawings = new RowDrawings();
    const rows = [row()];
    const [first] = drawings.draw(rows, { columns: 2, cap: 2, width: 30, height: 25 });
    const [wider] = drawings.draw(rows, { columns: 2, cap: 2, width: 35, height: 25 });
    const [more] = drawings.draw(rows, { columns: 3, cap: 3, width: 45, height: 25 });

    expect([wider.width, wider.viewBox, wider.strokes]).toEqual([35, '0 0 35 25', first.strokes]);
    expect(wider.dot).toBe(first.dot);
    expect(more.dot).not.toBe(first.dot);
  });
});
