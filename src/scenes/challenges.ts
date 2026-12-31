import { apply } from '../engine/apply';
import { storageTotals } from '../engine/inspect';
import type { Filter, ReadCompleted } from '../engine/types';
import { load, loadMany, TOTAL_ROWS } from './controls';
import { formatBytes, formatMs, formatRows } from './format';
import { AMOUNT_FILTER, CUSTOMER_FILTER } from './scenes';
import { RETRY_BATCH } from './tools';
import type { ToolId } from './tools';
import { act, advanceDays, newTable } from './world';
import type { TableWorld } from './world';

export type Goal = { readonly label: string; readonly isMet: boolean; readonly now: string };

export type Challenge = {
  readonly id: string;
  readonly title: string;
  readonly story: readonly string[];
  readonly start: () => TableWorld;
  readonly tools: readonly ToolId[];
  readonly goals: (table: TableWorld) => readonly Goal[];
  readonly lesson: string;
  /** Proof that it can be solved, and that the tempting fix fails. Used by the tests. */
  readonly solution: readonly ToolId[];
  readonly trap: readonly ToolId[];
};

/** Asks the engine without changing the table on screen. */
function ask(table: TableWorld, options: { version?: number; filter?: Filter } = {}): ReadCompleted | null {
  const [event] = apply(table.state, { type: 'read', at: table.now, ...options }).events;
  return event?.type === 'readCompleted' ? event : null;
}

function speedGoal(table: TableWorld, name: string, limit: number, filter?: Filter): Goal {
  const ms = ask(table, filter ? { filter } : {})?.cost.totalMs ?? Infinity;
  return { label: `${name} under ${formatMs(limit)} (simulated)`, isMet: ms < limit, now: formatMs(ms) };
}

function storageGoal(table: TableWorld, limit: number): Goal {
  const { bytes } = storageTotals(table.state);
  return { label: `Storage under ${formatBytes(limit)}`, isMet: bytes < limit, now: formatBytes(bytes) };
}

function historyGoal(table: TableWorld, version: number): Goal {
  const isMet = ask(table, { version }) !== null;
  return { label: `Version ${version} is still readable`, isMet, now: isMet ? 'Readable' : 'Files are gone' };
}

export const CHALLENGES: readonly Challenge[] = [
  {
    id: 'slow-with-history',
    title: 'Fast, without losing the past',
    story: [
      'A dashboard is slow. The table was loaded 100 times in small batches.',
      'An auditor still needs version 40.',
    ],
    start: () => loadMany(newTable('orders', 'orders'), 100, TOTAL_ROWS / 100),
    tools: ['query', 'optimize', 'vacuum', 'advanceWeek'],
    goals: (table) => [speedGoal(table, 'Full query', 500), historyGoal(table, 40), storageGoal(table, 60_000_000)],
    lesson: 'OPTIMIZE was enough. The doubled storage is the price of keeping version 40. VACUUM would have saved money nobody asked you to save.',
    solution: ['optimize'],
    trap: ['optimize', 'advanceWeek', 'vacuum'],
  },
  {
    id: 'storage-bill',
    title: 'The storage bill',
    story: [
      'This table was optimized ten days ago, and again one minute ago after a new batch of small loads. Nobody ever ran VACUUM.',
      'Yesterday\'s report used version 111, and must stay repeatable.',
    ],
    start: () => {
      const first = act(loadMany(newTable('orders', 'orders'), 100, TOTAL_ROWS / 100), { type: 'optimize' });
      return act(loadMany(advanceDays(first, 10), 10, TOTAL_ROWS / 10), { type: 'optimize' });
    },
    tools: ['query', 'optimize', 'vacuum', 'advanceDay', 'advanceWeek'],
    goals: (table) => [storageGoal(table, 85_000_000), historyGoal(table, 111), speedGoal(table, 'Full query', 600)],
    lesson: 'VACUUM today removes only the files that went out of use ten days ago. Waiting a week first would also have removed what version 111 needs.',
    solution: ['vacuum'],
    trap: ['advanceWeek', 'vacuum'],
  },
  {
    id: 'two-filters',
    title: 'Two teams, one table',
    story: [
      'Finance filters by amount. Support filters by customer. Both say the table is slow.',
      'The target file size of this table is 10 MB.',
    ],
    start: () => loadMany(newTable('orders', 'orders', { optimizeTargetFileSize: 10_001_000 }), 16, 500_000),
    tools: ['queryAmount', 'queryCustomer', 'optimize', 'zOrderAmount', 'zOrderCustomer', 'zOrderBoth'],
    goals: (table) => [
      speedGoal(table, 'Query by amount', 800, AMOUNT_FILTER),
      speedGoal(table, 'Query by customer', 800, CUSTOMER_FILTER),
    ],
    lesson: 'Sorting by one column helps one team and does nothing for the other. Sorting by both gives each team part of the gain.',
    solution: ['zOrderBoth'],
    trap: ['zOrderAmount', 'zOrderCustomer'],
  },
  {
    id: 'failed-job',
    title: 'Did it load or not?',
    story: [
      'The table should hold 2,000,000 orders. Last night\'s job, "nightly-orders" version 2, reported a failure.',
      'You don\'t know whether it failed before or after its commit. Make sure the batch is in there exactly once.',
    ],
    start: () => ({
      ...act(newTable('orders', 'orders'), load(TOTAL_ROWS), RETRY_BATCH),
      // Hide what happened. That is the puzzle, and the log has the answer.
      events: [],
    }),
    tools: ['query', 'retryBlind', 'retrySafe'],
    goals: (table) => {
      const rows = ask(table)?.rows ?? 0;
      const isChecked = table.events.some((event) => event.type === 'writeSkipped' || event.type === 'committed');
      return [
        { label: 'You ran the load again', isMet: isChecked, now: isChecked ? 'Done' : 'Not yet' },
        { label: 'Exactly 2,000,000 rows', isMet: rows === 2 * TOTAL_ROWS, now: formatRows(rows) },
      ];
    },
    lesson: 'The job had committed before it died. With its id and version, running it again was safe either way. That is the point: you don\'t need to know.',
    solution: ['retrySafe'],
    trap: ['retryBlind'],
  },
];
