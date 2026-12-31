import { load, loadMany, TOTAL_ROWS } from './controls';
import { act, advanceDays, runQuery } from './world';
import type { TableWorld } from './world';

// Buttons for free play.

export type Tool = {
  readonly label: string;
  readonly group: 'Load' | 'Query' | 'Maintain' | 'Time';
  readonly run: (table: TableWorld) => TableWorld;
};

export const TOOLS = {
  loadOne: { label: 'Load 1,000,000 rows at once', group: 'Load', run: (table) => act(table, load(TOTAL_ROWS)) },
  loadMany: { label: 'Load 1,000,000 rows in 100 loads', group: 'Load', run: (table) => loadMany(table, 100, TOTAL_ROWS / 100) },
  query: { label: 'Run query', group: 'Query', run: (table) => runQuery(table) },
  optimize: { label: 'OPTIMIZE', group: 'Maintain', run: (table) => act(table, { type: 'optimize' }) },
  vacuumDryRun: { label: 'VACUUM (dry run)', group: 'Maintain', run: (table) => act(table, { type: 'vacuum', dryRun: true }) },
  vacuum: { label: 'VACUUM', group: 'Maintain', run: (table) => act(table, { type: 'vacuum' }) },
  advanceDay: { label: 'Advance 1 day', group: 'Time', run: (table) => advanceDays(table, 1) },
  advanceWeek: { label: 'Advance 8 days', group: 'Time', run: (table) => advanceDays(table, 8) },
} as const satisfies Record<string, Tool>;

export type ToolId = keyof typeof TOOLS;

export const FREE_PLAY_TOOLS: readonly ToolId[] = [
  'loadOne', 'loadMany', 'query', 'optimize', 'vacuumDryRun', 'vacuum',
  'advanceDay', 'advanceWeek',
];
