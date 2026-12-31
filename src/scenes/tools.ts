import { load, loadMany, TOTAL_ROWS } from './controls';
import { AMOUNT_FILTER, CUSTOMER_FILTER } from './scenes';
import { act, advanceDays, runQuery } from './world';
import type { TableWorld } from './world';

// Buttons for free play and the challenges.

export type Tool = {
  readonly label: string;
  readonly group: 'Load' | 'Query' | 'Maintain' | 'Change' | 'Time';
  readonly run: (table: TableWorld) => TableWorld;
};

/** The batch in the retry challenge: order ids 1,000,001 to 2,000,000. */
export const RETRY_BATCH = {
  ...load(TOTAL_ROWS),
  firstOrderId: TOTAL_ROWS + 1,
  txn: { appId: 'nightly-orders', version: 2 },
};
const { txn: _txn, ...BLIND_BATCH } = RETRY_BATCH;

export const TOOLS = {
  loadOne: { label: 'Load 1,000,000 rows at once', group: 'Load', run: (table) => act(table, load(TOTAL_ROWS)) },
  loadMany: { label: 'Load 1,000,000 rows in 100 loads', group: 'Load', run: (table) => loadMany(table, 100, TOTAL_ROWS / 100) },
  retryBlind: { label: 'Load the batch again', group: 'Load', run: (table) => act(table, BLIND_BATCH) },
  retrySafe: { label: 'Load the batch again, with its id and version', group: 'Load', run: (table) => act(table, RETRY_BATCH) },
  query: { label: 'Run query', group: 'Query', run: (table) => runQuery(table) },
  queryAmount: { label: 'Query amount = 200', group: 'Query', run: (table) => runQuery(table, AMOUNT_FILTER) },
  queryCustomer: { label: 'Query customer 30,000', group: 'Query', run: (table) => runQuery(table, CUSTOMER_FILTER) },
  optimize: { label: 'OPTIMIZE', group: 'Maintain', run: (table) => act(table, { type: 'optimize' }) },
  zOrderAmount: { label: 'ZORDER BY (amount)', group: 'Maintain', run: (table) => act(table, { type: 'optimize', zOrderBy: ['amount'] }) },
  zOrderCustomer: { label: 'ZORDER BY (customer_id)', group: 'Maintain', run: (table) => act(table, { type: 'optimize', zOrderBy: ['customer_id'] }) },
  zOrderBoth: { label: 'ZORDER BY (amount, customer_id)', group: 'Maintain', run: (table) => act(table, { type: 'optimize', zOrderBy: ['amount', 'customer_id'] }) },
  vacuumDryRun: { label: 'VACUUM (dry run)', group: 'Maintain', run: (table) => act(table, { type: 'vacuum', dryRun: true }) },
  vacuum: { label: 'VACUUM', group: 'Maintain', run: (table) => act(table, { type: 'vacuum' }) },
  deleteRows: { label: 'DELETE orders 1 to 1,000', group: 'Change', run: (table) => act(table, { type: 'delete', filter: { column: 'order_id', min: 1, max: 1_000 } }) },
  updateRows: { label: 'UPDATE orders 5,000 to 6,000', group: 'Change', run: (table) => act(table, { type: 'update', filter: { column: 'order_id', min: 5_000, max: 6_000 } }) },
  crash: {
    label: 'Load, but crash before the commit',
    group: 'Change',
    run: (table) =>
      act(
        table,
        { type: 'beginWrite', id: 'job', write: { kind: 'append', fileCount: 5, rowsPerFile: 200_000, bytesPerRow: 20, fullRange: true } },
        { type: 'crashWrite', id: 'job' },
      ),
  },
  advanceDay: { label: 'Advance 1 day', group: 'Time', run: (table) => advanceDays(table, 1) },
  advanceWeek: { label: 'Advance 8 days', group: 'Time', run: (table) => advanceDays(table, 8) },
} as const satisfies Record<string, Tool>;

export type ToolId = keyof typeof TOOLS;

export const FREE_PLAY_TOOLS: readonly ToolId[] = [
  'loadOne', 'loadMany', 'query', 'queryAmount', 'optimize', 'zOrderAmount', 'vacuumDryRun', 'vacuum',
  'deleteRows', 'updateRows', 'crash', 'advanceDay', 'advanceWeek',
];
