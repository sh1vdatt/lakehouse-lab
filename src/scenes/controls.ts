import { act, newTable, runQuery } from './world';
import type { Step, TableWorld } from './world';

// Logic behind the interactive controls of some steps.

/** 20 bytes a row, so the sizes in the scenes are round numbers. */
export const load = (rowsPerFile: number, fileCount = 1): Step => ({
  type: 'append',
  fileCount,
  rowsPerFile,
  bytesPerRow: 20,
  fullRange: true,
});

export const loadMany = (table: TableWorld, count: number, rows: number): TableWorld =>
  act(table, ...Array.from({ length: count }, () => load(rows)));

export const TOTAL_ROWS = 1_000_000;
export const LOAD_COUNTS = [1, 10, 50, 100, 200, 500] as const;

/** The same 1,000,000 rows, split over a number of loads, then queried. */
export function tableWithLoads(id: string, label: string, count: number): TableWorld {
  const loaded = loadMany(newTable(id, label), count, TOTAL_ROWS / count);
  return { ...runQuery(loaded), batch: count };
}
