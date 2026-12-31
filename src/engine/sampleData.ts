import type { Random } from './random';
import type { AddFile, FileStats } from './types';

// The made-up "orders" table. Sizes and values are invented, not measured.

/** https://github.com/delta-io/delta/blob/master/PROTOCOL.md#schema-serialization-format */
export const SCHEMA_STRING = JSON.stringify({
  type: 'struct',
  fields: [
    { name: 'order_id', type: 'long', nullable: true, metadata: {} },
    { name: 'customer_id', type: 'long', nullable: true, metadata: {} },
    { name: 'order_date', type: 'date', nullable: true, metadata: {} },
    { name: 'amount', type: 'double', nullable: true, metadata: {} },
  ],
});

/** Columns with a number in them, and the smallest step between two values. */
export const NUMBER_COLUMNS = { order_id: 1, customer_id: 1, amount: 0.01 } as const;
export type NumberColumn = keyof typeof NUMBER_COLUMNS;

export function isNumberColumn(column: string): column is NumberColumn {
  return Object.hasOwn(NUMBER_COLUMNS, column);
}

export const FULL_RANGE = {
  customer_id: { min: 1, max: 100_000 },
  amount: { min: 1, max: 500 },
} as const;

// Simulated size: a fixed cost per file (footer and metadata) plus a cost per row.
export const SIMULATED_BYTES_PER_FILE = 1_000;
const SIMULATED_BYTES_PER_ROW = { min: 18, max: 22 };

export function dateText(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

export function makeAddFile(
  random: Random,
  input: {
    index: number;
    firstOrderId: number;
    rows: number;
    at: number;
    bytesPerRow?: number;
    fullRange?: boolean;
  },
): AddFile {
  const { index, firstOrderId, rows, at } = input;
  const orderDate = dateText(at);
  const amount = range(random, rows, [100, 5_000], [100, 50_000]);
  const customer = range(random, rows, [1, 1_000], [1, 100_000]);
  const isFull = input.fullRange === true && rows > 1;

  const stats: FileStats = {
    numRecords: rows,
    minValues: {
      order_id: firstOrderId,
      customer_id: isFull ? FULL_RANGE.customer_id.min : customer.min,
      order_date: orderDate,
      amount: isFull ? FULL_RANGE.amount.min : amount.min / 100,
    },
    maxValues: {
      order_id: firstOrderId + rows - 1,
      customer_id: isFull ? FULL_RANGE.customer_id.max : customer.max,
      order_date: orderDate,
      amount: isFull ? FULL_RANGE.amount.max : amount.max / 100,
    },
    nullCount: { order_id: 0, customer_id: 0, order_date: 0, amount: 0 },
  };
  const bytesPerRow =
    input.bytesPerRow ?? random.int(SIMULATED_BYTES_PER_ROW.min, SIMULATED_BYTES_PER_ROW.max);

  return makeFile(random, { index, size: SIMULATED_BYTES_PER_FILE + rows * bytesPerRow, at, stats, dataChange: true });
}

export function makeFile(
  random: Random,
  input: { index: number; size: number; at: number; stats: FileStats; dataChange: boolean },
): AddFile {
  return {
    // Data files must be uniquely named. The reference implementation uses a GUID.
    // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#data-files-1
    path: `part-${String(input.index).padStart(5, '0')}-${random.guid()}.snappy.parquet`,
    partitionValues: {},
    size: input.size,
    modificationTime: input.at,
    dataChange: input.dataChange,
    // `stats` is a JSON string in the log, as in the protocol's example `add` action.
    // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
    stats: JSON.stringify(input.stats),
  };
}

/** A file with one row has a single value, so its min and max must match. */
function range(
  random: Random,
  rows: number,
  [lowest, highestMin]: readonly [number, number],
  [, highest]: readonly [number, number],
): { min: number; max: number } {
  const min = random.int(lowest, highestMin);
  return { min, max: rows === 1 ? min : random.int(min, highest) };
}
