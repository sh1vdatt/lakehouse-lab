import type { Random } from './random';
import type { AddFile, Commit, FileStats } from './types';

// The made-up "orders" table. Sizes and values are invented, not measured.

/** https://github.com/delta-io/delta/blob/master/PROTOCOL.md#schema-serialization-format */
export const SCHEMA_STRING = JSON.stringify({
  type: 'struct',
  fields: [
    { name: 'order_id', type: 'long', nullable: true, metadata: {} },
    { name: 'order_date', type: 'date', nullable: true, metadata: {} },
    { name: 'amount', type: 'double', nullable: true, metadata: {} },
  ],
});

// Simulated size: a fixed cost per file (footer and metadata) plus a cost per row.
const SIMULATED_BYTES_PER_FILE = 1_000;
const SIMULATED_BYTES_PER_ROW = { min: 18, max: 22 };

export function makeAddFile(
  random: Random,
  input: { index: number; firstOrderId: number; rows: number; at: number },
): AddFile {
  const { index, firstOrderId, rows, at } = input;
  const orderDate = new Date(at).toISOString().slice(0, 10);
  const minCents = random.int(100, 5_000);
  // A file with one row has a single value, so its min and max must match.
  const maxCents = rows === 1 ? minCents : random.int(minCents, 50_000);

  const stats: FileStats = {
    numRecords: rows,
    minValues: { order_id: firstOrderId, order_date: orderDate, amount: minCents / 100 },
    maxValues: {
      order_id: firstOrderId + rows - 1,
      order_date: orderDate,
      amount: maxCents / 100,
    },
    nullCount: { order_id: 0, order_date: 0, amount: 0 },
  };

  return {
    // Data files must be uniquely named. The reference implementation uses a GUID.
    // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#data-files-1
    path: `part-${String(index).padStart(5, '0')}-${random.guid()}.snappy.parquet`,
    partitionValues: {},
    size:
      SIMULATED_BYTES_PER_FILE +
      rows * random.int(SIMULATED_BYTES_PER_ROW.min, SIMULATED_BYTES_PER_ROW.max),
    modificationTime: at,
    dataChange: true,
    // `stats` is a JSON string in the log, as in the protocol's example `add` action.
    // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
    stats: JSON.stringify(stats),
  };
}

/** Order ids carry on from the highest one the log has ever recorded. */
export function nextOrderId(log: readonly Commit[]): number {
  let highest = 0;
  for (const commit of log) {
    for (const action of commit.actions) {
      if (!('add' in action) || action.add.stats === undefined) continue;
      const stats = JSON.parse(action.add.stats) as Partial<FileStats>;
      const max = stats.maxValues?.['order_id'];
      if (typeof max === 'number' && max > highest) highest = max;
    }
  }
  return highest + 1;
}
