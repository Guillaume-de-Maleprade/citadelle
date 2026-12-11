import { LANE_CAP, graphWidth } from './graph-paths';

/**
 * A table row's height in px (`--table-row`), and the height its graph is
 * drawn at. Odd, so the dot's centre is on a half pixel (#135).
 */
export const TABLE_ROW_HEIGHT = 25;

/** A column of the table history style (#230), in its fixed order. */
export type ColumnName = 'graph' | 'description' | 'author' | 'date' | 'commit';

/** A column as the header and the rows lay it out. */
export interface TableColumn {
  name: ColumnName;
  label: string;
  /** Its width in px; the Description column grows past it to fill the pane. */
  width: number;
}

/** Each column's label, default width and minimum width, in table order. */
const COLUMNS: readonly (TableColumn & { min: number })[] = [
  { name: 'graph', label: 'Graph', width: graphWidth(LANE_CAP), min: graphWidth(1) },
  { name: 'description', label: 'Description', width: 360, min: 120 },
  { name: 'author', label: 'Author', width: 140, min: 60 },
  { name: 'date', label: 'Date', width: 130, min: 60 },
  { name: 'commit', label: 'Commit', width: 72, min: 60 },
];

/** A column width kept at or above the column's minimum. */
export function columnWidth(name: ColumnName, width: number): number {
  const min = COLUMNS.find((column) => column.name === name)!.min;
  return Math.max(min, Math.round(width));
}

/**
 * The table's columns at their saved widths (`saved`, by name), or their
 * defaults. The Graph column shows only with the commit graph on.
 */
export function tableColumns(
  saved: Readonly<Record<string, number>>,
  graph: boolean,
): TableColumn[] {
  return COLUMNS.filter((column) => graph || column.name !== 'graph').map(
    ({ name, label, width }) => ({
      name,
      label,
      width: columnWidth(name, saved[name] ?? width),
    }),
  );
}
