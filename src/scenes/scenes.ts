import { storageTotals } from '../engine/inspect';
import { load, loadMany, TOTAL_ROWS } from './controls';
import { formatBytes, formatMs, formatTimes } from './format';
import type { Scene } from './types';
import { act, mapTables, newTable, runQuery, tableAt } from './world';
import type { TableWorld, World } from './world';

// The guided scenes. Every number in the text comes from the engine.

const queryMs = (table: TableWorld) => table.read?.cost.totalMs ?? 0;
const storage = (table: TableWorld) => formatBytes(storageTotals(table.state).bytes);
const only = (change: (table: TableWorld) => TableWorld) => (world: World) => mapTables(world, change);

const smallFiles: Scene = {
  number: 3,
  title: 'Death by small files',
  summary: 'The same rows, loaded two ways. One query is far slower.',
  tradeOff: 'Frequent small loads keep the data fresh, but every query pays for every file.',
  start: () => ({ tables: [newTable('one', 'One big load'), newTable('many', '100 small loads')] }),
  steps: [
    {
      title: 'Same rows, two ways to load them',
      text: [
        'Both tables get the same 1,000,000 rows.',
        'The first gets them in one load. The second gets 10,000 rows a minute, 100 times, like a streaming job.',
      ],
      action: {
        label: 'Load',
        run: (world) => ({
          tables: world.tables.map((table) =>
            table.id === 'one' ? act(table, load(TOTAL_ROWS)) : loadMany(table, 100, TOTAL_ROWS / 100),
          ),
        }),
        result: (world) => [
          `${storage(tableAt(world, 0))} in 1 file, and ${storage(tableAt(world, 1))} in 100 files.`,
        ],
      },
    },
    {
      title: 'Which query is faster?',
      text: ['The same query will read every row of each table.'],
      question: {
        prompt: 'How does the table with 100 files compare?',
        options: ['About the same speed', 'About 2 times slower', 'About 20 times slower'],
        answer: 2,
        why: 'Run it and see where the time goes.',
      },
    },
    {
      title: 'Run it on both',
      text: ['One query on each table.'],
      action: {
        label: 'Run query',
        run: only(runQuery),
        result: (world) => {
          const [fast, slow] = [queryMs(tableAt(world, 0)), queryMs(tableAt(world, 1))];
          return [`${formatMs(fast)} against ${formatMs(slow)}: ${formatTimes(slow / fast)} slower (simulated).`];
        },
      },
    },
    {
      title: 'The time went into opening files',
      text: (world) => {
        const cost = tableAt(world, 1).read?.cost;
        return [
          `Look at the bars. Reading the data takes about the same time in both, because the data is the same size.`,
          `Opening 100 files took ${formatMs(cost?.openMs ?? 0)} of the ${formatMs(cost?.totalMs ?? 0)}. The rows were never the problem. The number of files was.`,
        ];
      },
    },
    {
      title: 'Try it yourself',
      text: ['Always 1,000,000 rows. Change how many loads they arrive in, and watch the query.'],
      control: 'loads',
    },
  ],
};

export const SCENES: readonly [Scene, ...Scene[]] = [smallFiles];

export function findScene(number: number): Scene | undefined {
  return SCENES.find((scene) => scene.number === number);
}
