import { storageTotals } from '../engine/inspect';
import { statsOf } from '../engine/log';
import type { Filter } from '../engine/types';
import { load, loadMany, raceTable, TOTAL_ROWS } from './controls';
import { formatBytes, formatCount, formatMs, formatRows, formatTimes } from './format';
import type { Scene } from './types';
import { act, advanceDays, lastEvent, mapTable, mapTables, newTable, runQuery, tableAt, viewVersion } from './world';
import type { TableWorld, World } from './world';

// The guided scenes. Every number in the text comes from the engine.

const queryMs = (table: TableWorld) => table.read?.cost.totalMs ?? 0;
const previousMs = (table: TableWorld) => table.previousRead?.cost.totalMs ?? 0;
const storage = (table: TableWorld) => formatBytes(storageTotals(table.state).bytes);
const only = (change: (table: TableWorld) => TableWorld) => (world: World) => mapTables(world, change);
const id = (value: number): Filter => ({ column: 'order_id', min: value, max: value });

const slowTable = () => loadMany(newTable('orders', 'orders'), 100, TOTAL_ROWS / 100);
const optimizedTable = () => act(slowTable(), { type: 'optimize' });

const parquet: Scene = {
  number: 1,
  title: 'Inside a Parquet file',
  summary: 'Row groups, columns and a footer. See which parts a query must read.',
  tradeOff: 'More row groups let a query skip more, but each one adds metadata and more separate reads.',
  start: () => ({ tables: [act(newTable('orders', 'orders'), load(TOTAL_ROWS))] }),
  steps: [
    {
      title: 'A table is made of files like this one',
      text: [
        'Delta stores data in Parquet files. Rows are cut into row groups, going down. Each row group holds one chunk per column, going across.',
        'The footer at the end says where every chunk is. It can also hold the lowest and highest value in each chunk.',
      ],
      control: 'parquet',
    },
    {
      title: 'Read less',
      text: [
        'Pick fewer columns, or search for one order. Lit parts must be read. Dark parts are never touched.',
        'The reader opens the footer first, and uses it to decide what to skip.',
      ],
      control: 'parquet',
    },
    {
      title: 'So are more row groups always better?',
      text: ['You search for one order in a file of 1,000,000 rows. Then you read the whole file.'],
      question: {
        prompt: 'What happens if you cut the file into 50 row groups instead of 5?',
        options: ['Both queries get faster', 'The search gets faster, the full read gets slower', 'Nothing changes'],
        answer: 1,
        why: 'The search skips more rows. The full read now makes many more small reads, and the footer is bigger.',
      },
      control: 'parquet',
    },
    {
      title: 'The same idea, one level up',
      text: [
        'Delta keeps the lowest and highest value of whole files in its log. So it can skip a file without opening it.',
        'From here on, the lab treats a file as one block: it is either read in full or skipped. Real engines also skip inside files, as you just saw.',
      ],
    },
  ],
};

const firstWrite: Scene = {
  number: 2,
  title: 'Your first write',
  summary: 'Files arrive first. Nobody sees them until the commit.',
  tradeOff: 'A commit for every tiny batch gives fresh data, but leaves many small files. That is scene 3.',
  start: () => ({ tables: [act(newTable('orders', 'orders'), load(500_000))] }),
  steps: [
    {
      title: 'A job starts writing',
      text: ['The table has one file with 500,000 rows. A job now adds 500,000 more rows, in 4 files.'],
      action: {
        label: 'Write the files',
        run: only((table) =>
          act(table, {
            type: 'beginWrite',
            id: 'job',
            write: { kind: 'append', fileCount: 4, rowsPerFile: 125_000, bytesPerRow: 20, fullRange: true },
          }),
        ),
        result: () => ['Four new files are in storage. They are not lit, because no table version uses them.'],
      },
    },
    {
      title: 'Someone runs a query now',
      text: ['The new files are complete and in the right folder.'],
      question: {
        prompt: 'How many rows does the reader see?',
        options: ['500,000', '1,000,000', 'An error, because a write is running'],
        answer: 0,
        why: 'A reader asks the log which files belong to the table. The log does not mention the new files yet.',
      },
      action: {
        label: 'Run query',
        run: only(runQuery),
        result: (world) => [`The reader saw ${formatRows(tableAt(world).read?.rows ?? 0)}.`],
      },
    },
    {
      title: 'Commit',
      text: ['The job now adds one small JSON file to the log. That single file is the whole commit.'],
      action: {
        label: 'Commit',
        run: only((table) => act(table, { type: 'commitWrite', id: 'job' })),
        result: () => ['All four files became part of the table at the same moment. A reader sees all of them or none.'],
      },
    },
    {
      title: 'Query again',
      text: ['Same table, one version later.'],
      action: {
        label: 'Run query',
        run: only(runQuery),
        result: (world) => [`Now the reader saw ${formatRows(tableAt(world).read?.rows ?? 0)}.`],
      },
    },
    {
      title: 'The catch',
      text: [
        'Commits are cheap, so it is tempting to commit every minute. Readers then always have fresh data.',
        'But every commit adds at least one new file. The next scene shows what that does to a query.',
      ],
    },
  ],
};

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

const batch = { ...load(TOTAL_ROWS), firstOrderId: 1 };
const nightly = (version: number, firstOrderId = 1) => ({ ...batch, firstOrderId, txn: { appId: 'nightly-orders', version } });

const crash: Scene = {
  number: 6,
  title: 'Spark dies mid-write',
  summary: 'Orphan files, a blind retry, and a safe retry.',
  tradeOff: 'A safe retry needs a stable job id and version. Reuse one for new data, and that data is silently dropped.',
  start: () => ({ tables: [newTable('orders', 'orders')] }),
  steps: [
    {
      title: 'The job writes its files',
      text: ['A nightly job loads 1,000,000 orders in 5 files. Its files reach storage first.'],
      action: {
        label: 'Start the job',
        run: only((table) =>
          act(table, { type: 'beginWrite', id: 'job', write: { kind: 'append', fileCount: 5, rowsPerFile: 200_000, bytesPerRow: 20, fullRange: true } }),
        ),
      },
    },
    {
      title: 'Then it dies',
      text: ['The machine is lost before the commit.'],
      question: {
        prompt: 'What does a reader see?',
        options: ['A damaged table', 'Some of the new rows', 'The table as it was'],
        answer: 2,
        why: 'No commit, no change. The files that were left behind are called orphans.',
      },
      action: {
        label: 'Crash',
        run: only((table) => runQuery(act(table, { type: 'crashWrite', id: 'job' }))),
        result: (world) => [
          `The reader sees ${formatRows(tableAt(world).read?.rows ?? 0)}, which is correct. But ${storage(tableAt(world))} of orphan files stay in storage until VACUUM finds them, after 7 days.`,
        ],
      },
    },
    {
      title: 'A worse crash',
      text: ['The job runs again and commits. Then it dies before it can report success. The scheduler sees a failed job, so it runs the same load again.'],
      action: {
        label: 'Load, lose the reply, load again',
        run: only((table) => runQuery(act(table, batch, batch))),
        result: (world) => [`The table now has ${formatRows(tableAt(world).read?.rows ?? 0)}. Every order is in there twice.`],
      },
    },
    {
      title: 'The safe way',
      text: [
        'Start over with an empty table. This time the job sends an id and a version with its data: "nightly-orders", version 1.',
        'Delta stores them in the same commit as the data.',
      ],
      action: {
        label: 'Load, lose the reply, load again',
        run: () => ({ tables: [runQuery(act(newTable('orders', 'orders'), nightly(1), nightly(1)))] }),
        result: (world) => [
          `Exactly ${formatRows(tableAt(world).read?.rows ?? 0)}. The second run found version 1 in the log and skipped its write.`,
        ],
      },
    },
    {
      title: 'The new risk',
      text: ['The next night there are 1,000,000 new orders. But someone forgot to raise the version, so the job sends "nightly-orders", version 1 again.'],
      question: {
        prompt: 'What happens to the new orders?',
        options: ['They are added', 'The job fails with an error', 'They are dropped without an error'],
        answer: 2,
        why: 'Delta compares only the id and the version. It never looks at the data.',
      },
      action: {
        label: 'Load the new orders',
        run: only((table) => runQuery(act(table, nightly(1, TOTAL_ROWS + 1)))),
        result: (world) => [`Still ${formatRows(tableAt(world).read?.rows ?? 0)}. The new orders are missing, and the job looks fine.`],
      },
    },
  ],
};

const collide: Scene = {
  number: 7,
  title: 'Two writers collide',
  summary: 'Two jobs write at the same time. Who wins, and who has to start over?',
  tradeOff: 'Big, slow rewrites are easy to schedule, but more likely to lose a race and waste all their work.',
  start: () => ({ tables: [raceTable()] }),
  steps: [
    {
      title: 'Nobody takes a lock',
      text: [
        'Both writers read version 4, write their files, and try to commit. The first one becomes version 5.',
        'The second one must then check: did version 5 change anything I relied on?',
      ],
    },
    {
      title: 'Predict the result',
      text: ['Pick two jobs. The first one commits first. Does the second one still get in?'],
      control: 'race',
    },
    {
      title: 'The pattern',
      text: [
        'An append reads nothing, so it never loses. OPTIMIZE loses only if a file it read is gone.',
        'UPDATE and DELETE are the fragile ones. On a table without partitions, open-source Delta and Fabric fail them when the winner added any file. Even a plain append of new orders is enough.',
        'Databricks is more relaxed by default: there, a plain append does not make them fail.',
      ],
    },
    {
      title: 'What losing costs',
      text: [
        'The loser already wrote all its files. They are now orphans, and the work must be done again.',
        'So keep rewrites short, or run them when nobody else writes. Partitions help too, when the jobs touch different ones. Databricks can also check conflicts row by row, which this lab does not model.',
      ],
    },
  ],
};

export const AMOUNT_FILTER: Filter = { column: 'amount', min: 200, max: 200 };
export const CUSTOMER_FILTER: Filter = { column: 'customer_id', min: 30_000, max: 30_000 };
const overlapping = () =>
  loadMany(newTable('orders', 'orders', { optimizeTargetFileSize: 10_001_000 }), 16, 500_000);
const opened = (table: TableWorld) => `${table.read?.filesScanned ?? 0} of ${(table.read?.filesScanned ?? 0) + (table.read?.filesSkipped ?? 0)} files`;

const zOrder: Scene = {
  number: 8,
  title: 'Z-order and data skipping',
  summary: 'Two common filters, one table. You cannot make both perfect.',
  tradeOff: 'One column makes one filter very fast. Two columns make both only fairly fast. And every run rewrites everything.',
  start: () => ({ tables: [overlapping()] }),
  steps: [
    {
      title: 'A filter that skips nothing',
      text: [
        '16 files. Every file holds orders of all amounts and all customers.',
        'People search by amount and by customer. (This scene uses a small target file size of 10 MB. With the usual 1 GB, this table would be a single file.)',
      ],
      action: {
        label: 'Query amount = 200',
        run: only((table) => runQuery(table, AMOUNT_FILTER)),
        result: (world) => [`It opened ${opened(tableAt(world))}. Each file's range includes 200, so none could be skipped.`],
      },
    },
    {
      title: 'Z-order by amount',
      text: ['This rewrites the files so that similar amounts sit together.'],
      action: {
        label: 'OPTIMIZE ZORDER BY (amount)',
        run: only((table) => runQuery(act(table, { type: 'optimize', zOrderBy: ['amount'] }), AMOUNT_FILTER)),
        result: (world) => [
          `The same query opened ${opened(tableAt(world))}: ${formatMs(previousMs(tableAt(world)))} became ${formatMs(queryMs(tableAt(world)))} (simulated).`,
        ],
      },
    },
    {
      title: 'And the other filter?',
      text: ['Now someone searches for customer 30,000.'],
      question: {
        prompt: 'How many of the 16 files does it open?',
        options: ['1', '4', '16'],
        answer: 2,
        why: 'The rows are sorted by amount. Any customer can be in any file.',
      },
      action: {
        label: 'Query customer 30,000',
        run: only((table) => runQuery(table, CUSTOMER_FILTER)),
        result: (world) => [`It opened ${opened(tableAt(world))}.`],
      },
    },
    {
      title: 'Z-order by both',
      text: ['Two columns have to share the same 16 files.'],
      action: {
        label: 'OPTIMIZE ZORDER BY (amount, customer_id)',
        run: only((table) =>
          runQuery(runQuery(act(table, { type: 'optimize', zOrderBy: ['amount', 'customer_id'] }), AMOUNT_FILTER), CUSTOMER_FILTER),
        ),
        result: (world) => [
          `Customer opens ${opened(tableAt(world))}. Amount now opens ${tableAt(world).previousRead?.filesScanned ?? 0} as well, where it was 1.`,
          'Both filters are fairly fast. Neither is as fast as it could be.',
        ],
      },
    },
    {
      title: 'Run it again',
      text: ['Nothing changed since the last run.'],
      action: {
        label: 'OPTIMIZE ZORDER BY (amount, customer_id)',
        run: only((table) => act(table, { type: 'optimize', zOrderBy: ['amount', 'customer_id'] })),
        result: (world) => {
          const event = lastEvent(tableAt(world), 'optimized');
          return [
            `It rewrote all ${event?.filesRemoved ?? 0} files again: ${formatBytes(event?.bytesWritten ?? 0)} written. Plain OPTIMIZE would have done nothing.`,
            'For new tables, Databricks recommends liquid clustering instead of Z-order.',
          ];
        },
      },
    },
  ],
};

const changes: Scene = {
  number: 9,
  title: 'Delete one row',
  summary: 'Rewrite the file, or just mark the row? Pay now, or pay on every read.',
  tradeOff: 'Rewriting makes the delete slow and reads fast. Deletion vectors do the opposite.',
  start: () => ({
    tables: [
      act(newTable('copy', 'Rewrite the file'), load(TOTAL_ROWS)),
      act(newTable('vector', 'Deletion vector', { deletionVectors: true }), load(TOTAL_ROWS)),
    ],
  }),
  steps: [
    {
      title: 'One customer asks to be forgotten',
      text: ['Both tables have one file with 1,000,000 rows. You delete a single row from each.', 'Parquet files are never changed in place.'],
      question: {
        prompt: 'How much does the first table have to write?',
        options: ['Almost nothing', 'About 20 bytes, the size of the row', 'About 20 MB, the whole file'],
        answer: 2,
        why: 'It copies the other 999,999 rows to a new file. The second table only writes a small file that marks the row.',
      },
      action: {
        label: 'DELETE one row',
        run: only((table) => act(table, { type: 'delete', filter: id(500) })),
        result: (world) => {
          const written = [0, 1].map((index) => formatBytes(lastEvent(tableAt(world, index), 'rowsChanged')?.bytesWritten ?? 0));
          return [`The first table wrote ${written[0]}. The second wrote ${written[1]} (an invented size).`];
        },
      },
    },
    {
      title: 'Now read both',
      text: ['The second table must check the marks each time it reads the file.'],
      action: {
        label: 'Run query',
        run: only(runQuery),
        result: (world) => [
          `Both see ${formatRows(tableAt(world, 1).read?.rows ?? 0)}. The second table pays ${formatMs(tableAt(world, 1).read?.cost.deletionVectorMs ?? 0)} extra, and will pay it on every query (simulated).`,
        ],
      },
    },
    {
      title: 'The row is still there',
      text: (world) => {
        const add = tableAt(world, 1).read?.activeFiles[0];
        return [
          `The second table's data file still has ${formatRows(add ? (statsOf(add)?.numRecords ?? 0) : 0)}. One is only marked as deleted.`,
          'In the first table, the old file with the row is also still in storage.',
        ];
      },
      question: {
        prompt: 'When is the deleted row really gone from storage?',
        options: ['Right after the DELETE', 'After the file is rewritten, and VACUUM deletes the old one', 'After 100 more commits'],
        answer: 1,
        why: 'This matters when someone has a legal right to be forgotten. DELETE alone is not enough.',
      },
    },
    {
      title: 'Clean up the marks',
      text: ['REORG TABLE … APPLY (PURGE) rewrites the files that have marks. So the second table pays for the rewrite after all, but at a time you choose.'],
      action: {
        label: 'REORG … APPLY (PURGE)',
        run: (world) => mapTable(world, 'vector', (table) => runQuery(act(table, { type: 'optimize', purge: true }))),
        result: (world) => [`Reads are back to full speed: ${formatMs(queryMs(tableAt(world, 1)))} (simulated).`],
      },
    },
    {
      title: 'And finally, VACUUM',
      text: ['The old files still hold the deleted row.'],
      action: {
        label: 'Advance 8 days and VACUUM both',
        run: only((table) => act(advanceDays(table, 8), { type: 'vacuum' })),
        result: () => ['Now the row is gone from both tables, and so is the option to go back.'],
      },
    },
  ],
};

export const SCENES: readonly Scene[] = [parquet, firstWrite, smallFiles, optimize, vacuum, crash, collide, zOrder, changes];

export function findScene(number: number): Scene | undefined {
  return SCENES.find((scene) => scene.number === number);
}
