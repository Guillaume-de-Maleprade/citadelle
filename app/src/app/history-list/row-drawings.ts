import { Frame, RowGraph, rowGraph } from './graph-paths';
import { GraphRow } from './lane-layout';

/** The frame every row is drawn in, with the lanes to draw each row across. */
export type DrawFrame = Frame & { columns: number };

/**
 * The history rows' drawings, kept per row while the lanes and height stay:
 * a new page only draws its own rows, and dragging the Graph column's border
 * (#230) only redraws when a lane comes or goes.
 */
export class RowDrawings {
  private drawn = new WeakMap<GraphRow, RowGraph>();
  /** The frame the kept drawings were made in, its width aside. */
  private drawnFrame = '';

  /** Each row's drawing in `frame`; `null` draws each row across its own lanes. */
  draw(rows: readonly GraphRow[], frame: DrawFrame | null): RowGraph[] {
    const key = JSON.stringify({ ...frame, width: undefined });
    if (key !== this.drawnFrame) this.drawn = new WeakMap();
    this.drawnFrame = key;
    const width = frame?.width;
    return rows.map((row) => {
      let drawing = this.drawn.get(row);
      if (!drawing) {
        drawing = rowGraph(row, frame?.columns ?? row.width, frame ?? {});
        this.drawn.set(row, drawing);
      }
      // The lines and dots stay put; only the column and its drawing area widen.
      if (width !== undefined && drawing.width !== width) {
        const height = drawing.viewBox.split(' ')[3];
        drawing = { ...drawing, width, viewBox: `0 0 ${width} ${height}` };
        this.drawn.set(row, drawing);
      }
      return drawing;
    });
  }
}
