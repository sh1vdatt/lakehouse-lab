import { act, newTable, runQuery } from './world';
import type { Step, TableWorld, World } from './world';
import type { EngineEvent, WriteInput } from '../engine/types';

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

// Order ids 1 to 1,000 are in the first file, 1,001 to 2,000 in the second, and so on.
export const RACE_WRITES = {
  append: { label: 'Append new orders', write: { kind: 'append', fileCount: 1, rowsPerFile: 1_000, bytesPerRow: 20 } },
  optimize: { label: 'OPTIMIZE', write: { kind: 'optimize' } },
  deleteOne: { label: 'DELETE order 5 (file 1)', write: { kind: 'delete', filter: { column: 'order_id', min: 5, max: 5 } } },
  deleteOther: { label: 'DELETE order 1,500 (file 2)', write: { kind: 'delete', filter: { column: 'order_id', min: 1_500, max: 1_500 } } },
  update: { label: 'UPDATE order 2,500 (file 3)', write: { kind: 'update', filter: { column: 'order_id', min: 2_500, max: 2_500 } } },
} as const satisfies Record<string, { label: string; write: WriteInput }>;

export type RaceWrite = keyof typeof RACE_WRITES;

export function raceTable(): TableWorld {
  return loadMany(newTable('orders', 'orders'), 4, 1_000);
}

export type RaceResult = {
  readonly world: World;
  readonly isConflict: boolean;
  readonly event: EngineEvent;
};

/** Both writers read version 4. The first one commits, then the second one tries. */
export function race(first: RaceWrite, second: RaceWrite): RaceResult {
  const table = act(
    raceTable(),
    { type: 'beginWrite', id: 'first', write: RACE_WRITES[first].write },
    { type: 'beginWrite', id: 'second', write: RACE_WRITES[second].write },
    { type: 'commitWrite', id: 'first' },
    { type: 'commitWrite', id: 'second' },
  );
  const event = table.events.findLast((entry) => entry.type === 'conflict' || entry.type === 'committed');
  if (event === undefined) throw new Error('The race ended without a result');
  return { world: { tables: [table] }, isConflict: event.type === 'conflict', event };
}
