import { storageTotals } from '../engine/inspect';
import { load, loadMany, TOTAL_ROWS } from './controls';
import { formatBytes, formatCount, formatMs, formatRows, formatTimes } from './format';
import type { Scene } from './types';
import { act, advanceDays, lastEvent, mapTables, newTable, runQuery, tableAt, viewVersion } from './world';
import type { TableWorld, World } from './world';

// The guided scenes. Every number in the text comes from the engine.

const queryMs = (table: TableWorld) => table.read?.cost.totalMs ?? 0;
const previousMs = (table: TableWorld) => table.previousRead?.cost.totalMs ?? 0;
const storage = (table: TableWorld) => formatBytes(storageTotals(table.state).bytes);
const only = (change: (table: TableWorld) => TableWorld) => (world: World) => mapTables(world, change);

const slowTable = () => loadMany(newTable('orders', 'orders'), 100, TOTAL_ROWS / 100);
const optimizedTable = () => act(slowTable(), { type: 'optimize' });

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

const optimize: Scene = {
  number: 4,
  title: 'OPTIMIZE to the rescue',
  summary: 'Pack 100 small files into one. Then look at the storage.',
  tradeOff: 'Queries get much faster, but OPTIMIZE costs a full rewrite, and storage doubles until VACUUM.',
  start: () => ({ tables: [runQuery(slowTable())] }),
  steps: [
    {
      title: 'The slow table',
      text: (world) => [
        `This is the table with 100 small files. A query takes ${formatMs(queryMs(tableAt(world)))} (simulated).`,
        'OPTIMIZE reads the small files and writes their rows into bigger ones.',
      ],
      question: {
        prompt: 'What happens to storage when OPTIMIZE packs 100 files into 1?',
        options: ['It drops', 'It stays the same', 'It doubles'],
        answer: 2,
        why: 'The new file is a copy of all the rows, and the old files are not deleted. Watch the storage meter.',
      },
    },
    {
      title: 'Run it',
      text: ['Watch three things: the files, the log and the storage meter.'],
      action: {
        label: 'OPTIMIZE',
        run: only((table) => act(table, { type: 'optimize' })),
        result: (world) => [
          `One new version. 1 file is in use, and ${formatCount(lastEvent(tableAt(world), 'optimized')?.filesRemoved ?? 0, 'old file')} are out of use but still in storage.`,
        ],
      },
    },
    {
      title: 'Query again',
      text: ['Same rows, same query.'],
      action: {
        label: 'Run query',
        run: only(runQuery),
        result: (world) => {
          const table = tableAt(world);
          return [`${formatMs(previousMs(table))} became ${formatMs(queryMs(table))}: ${formatTimes(previousMs(table) / queryMs(table))} faster (simulated).`];
        },
      },
    },
    {
      title: 'What did it cost?',
      text: (world) => {
        const table = tableAt(world);
        // The same run again, to read its cost. Scenes always start from the same table.
        const cost = lastEvent(optimizedTable(), 'optimized')?.costMs ?? 0;
        const saved = previousMs(table) - queryMs(table);
        return [
          `Storage went from ${storage(slowTable())} to ${storage(table)}. The old files stay, so older versions still work.`,
          `The rewrite itself took ${formatMs(cost)}, and saves ${formatMs(saved)} per query. It pays off from query number ${Math.ceil(cost / saved)}. If nobody reads the table, it was wasted work.`,
        ];
      },
    },
    {
      title: 'Run it a second time',
      text: ['Everything is already in one file.'],
      action: {
        label: 'OPTIMIZE',
        run: only((table) => act(table, { type: 'optimize' })),
        result: () => ['Nothing happened, and there is no new version. This kind of OPTIMIZE is safe to repeat.'],
      },
    },
  ],
};

const vacuum: Scene = {
  number: 5,
  title: 'VACUUM',
  summary: 'Get the storage back, and lose the past.',
  tradeOff: 'You trade history for storage.',
  start: () => ({ tables: [optimizedTable()] }),
  steps: [
    {
      title: 'Travel to version 50',
      text: ['The table was just optimized. The 100 small files are out of use, but still in storage.'],
      action: {
        label: 'Query version 50',
        run: only((table) => runQuery(viewVersion(table, 50))),
        result: (world) => [
          `It works: ${formatRows(tableAt(world).read?.rows ?? 0)}. The log knows which 50 files version 50 used, and they are all still there.`,
        ],
      },
    },
    {
      title: 'VACUUM now',
      text: ['VACUUM deletes files the table no longer uses. There are 100 of them.'],
      question: {
        prompt: 'How many files will it delete right now?',
        options: ['100', '50, because version 50 was just read', 'None'],
        answer: 2,
        why: 'Files must be out of use for 7 days (the default). These were removed only minutes ago.',
      },
      action: {
        label: 'VACUUM',
        run: only((table) => act(viewVersion(table, Infinity), { type: 'vacuum' })),
        result: () => [
          'Nothing was deleted. The clock starts when a file is removed from the table, not when it was written.',
          'The wait protects long queries that are still reading the old files.',
        ],
      },
    },
    {
      title: 'Wait 8 days, then VACUUM again',
      text: ['This moves the simulated clock.'],
      action: {
        label: 'Advance 8 days and VACUUM',
        run: only((table) => act(advanceDays(table, 8), { type: 'vacuum' })),
        result: (world) => [`Storage is down to ${storage(tableAt(world))}. The 100 old files are gone.`],
      },
    },
    {
      title: 'Travel to version 50 again',
      text: ['The log still has version 50.'],
      action: {
        label: 'Query version 50',
        run: only((table) => runQuery(viewVersion(table, 50))),
        result: () => [
          'It fails. The log remembers which files it needs, but the files are gone.',
          'You traded history for storage.',
        ],
      },
    },
    {
      title: 'Two things to know',
      text: [
        'Newer engines (Delta 4.1 and later, Databricks Runtime 18 and later) refuse to read a version older than the retention period, even if VACUUM never ran.',
        'To keep more history, raise the table property delta.deletedFileRetentionDuration. Then you pay for the storage instead.',
      ],
    },
  ],
};

export const SCENES: readonly [Scene, ...Scene[]] = [smallFiles, optimize, vacuum];

export function findScene(number: number): Scene | undefined {
  return SCENES.find((scene) => scene.number === number);
}
