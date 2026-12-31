import { appendInfo, changeInfo, optimizeInfo } from './commitInfo';
import { queryCost, rewriteCostMs } from './cost';
import { replay, statsOf, visibleRows } from './log';
import { createRandom } from './random';
import {
  dateText,
  isNumberColumn,
  makeAddFile,
  makeFile,
  NUMBER_COLUMNS,
  SIMULATED_BYTES_PER_FILE,
} from './sampleData';
import { canSkip, describeFilter } from './skipping';
import type {
  Action,
  AddFile,
  DataFile,
  EngineEvent,
  ErrorCode,
  FileStats,
  Filter,
  LogAction,
  OpenWrite,
  RemoveFile,
  TableState,
  WriteInput,
} from './types';

// The first half of every write: work out the new files and log actions. Nothing here
// is visible to readers until the commit.

type WriteOf<K extends WriteInput['kind']> = Extract<WriteInput, { kind: K }>;

export type Prepared =
  | {
      readonly ok: true;
      readonly write: Omit<OpenWrite, 'id'>;
      readonly randomState: number;
      readonly nextOrderId: number;
      /** What to report once the write commits. */
      readonly summary: readonly EngineEvent[];
    }
  /** The write has nothing to do, so there will be no commit. */
  | { readonly ok: false; readonly event: EngineEvent };

const failure = (code: ErrorCode, message: string): Prepared => ({
  ok: false,
  event: { type: 'error', code, message },
});

export function toWriteInput(action: Extract<Action, { type: WriteInput['kind'] }>): WriteInput {
  const { type, at: _at, ...input } = action;
  return { kind: type, ...input } as WriteInput;
}

export function prepareWrite(state: TableState, input: WriteInput, at: number): Prepared {
  switch (input.kind) {
    case 'append':
      return prepareAppend(state, input, at);
    case 'optimize':
      return prepareOptimize(state, at);
    case 'delete':
    case 'update':
      return prepareChange(state, input, at);
  }
}

function latestVersion(state: TableState): number {
  return state.log.at(-1)?.version ?? -1;
}

function prepareAppend(state: TableState, input: WriteOf<'append'>, at: number): Prepared {
  const { fileCount, rowsPerFile, bytesPerRow, fullRange, txn } = input;
  if (!isPositiveWhole(fileCount) || !isPositiveWhole(rowsPerFile)) {
    return failure(
      'INVALID_APPEND',
      `An append needs at least one file and one row per file, in whole numbers. Got ${fileCount} files and ${rowsPerFile} rows per file.`,
    );
  }

  // Spark skips the whole write when the table has already recorded this application id
  // with an equal or higher version. It does not look at the data.
  // https://docs.delta.io/delta-batch/#idempotent-writes
  // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#transaction-identifiers
  if (txn !== undefined) {
    const recorded = recordedTxnVersion(state, txn.appId);
    if (recorded !== null && recorded >= txn.version) {
      return { ok: false, event: { type: 'writeSkipped', appId: txn.appId, version: txn.version } };
    }
  }

  const random = createRandom(state.randomState);
  const firstOrderId = input.firstOrderId ?? state.nextOrderId;
  const adds = Array.from({ length: fileCount }, (_, index) =>
    makeAddFile(random, {
      index,
      firstOrderId: firstOrderId + index * rowsPerFile,
      rows: rowsPerFile,
      at,
      ...(bytesPerRow === undefined ? {} : { bytesPerRow }),
      ...(fullRange === undefined ? {} : { fullRange }),
    }),
  );

  return {
    ok: true,
    write: {
      operation: 'WRITE',
      readVersion: latestVersion(state),
      readPaths: [],
      isBlindAppend: true,
      changesData: true,
      files: adds.map((add) => toDataFile(add, at)),
      actions: [{ commitInfo: appendInfo(at) }, ...adds.map((add) => ({ add }))],
      ...(txn === undefined ? {} : { txn: { ...txn, lastUpdated: at } }),
      removedRows: {},
    },
    randomState: random.state(),
    nextOrderId: Math.max(state.nextOrderId, firstOrderId + fileCount * rowsPerFile),
    summary: [],
  };
}

/** The newest version recorded for an application, or null. */
export function recordedTxnVersion(state: TableState, appId: string): number | null {
  for (const commit of state.log.toReversed()) {
    for (const action of commit.actions) {
      if ('txn' in action && action.txn.appId === appId) return action.txn.version;
    }
  }
  return null;
}

/**
 * Bin-packing: files under the minimum size, smallest first, fill bins up to the target.
 * A bin with one file is left alone, so a second run finds nothing to do.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/commands/OptimizeTableCommand.scala
 * https://docs.delta.io/optimizations-oss/
 *
 * The data does not change, so every action has `dataChange: false`.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
 */
function prepareOptimize(state: TableState, at: number): Prepared {
  const { optimizeMinFileSize: minSize, optimizeTargetFileSize: target } = state.settings;
  const random = createRandom(state.randomState);
  const candidates = replay(state.log, latestVersion(state)).filter((file) => file.size < minSize);
  const bins = packBins(candidates, target).filter((bin) => bin.length > 1);
  if (bins.length === 0) return { ok: false, event: { type: 'nothingToOptimize' } };

  const old = bins.flat();
  const adds: AddFile[] = [];
  const removedRows: Record<string, readonly Filter[]> = {};
  for (const bin of bins) {
    const merged = mergeFiles(bin);
    const add = makeFile(random, {
      index: adds.length,
      size: SIMULATED_BYTES_PER_FILE + merged.dataBytes,
      at,
      stats: merged.stats,
      dataChange: false,
    });
    adds.push(add);
    const gone = bin.flatMap((file) => state.removedRows[file.path] ?? []);
    if (gone.length > 0) removedRows[add.path] = gone;
  }

  const bytesWritten = sum(adds, (add) => add.size);
  return {
    ok: true,
    write: {
      operation: 'OPTIMIZE',
      readVersion: latestVersion(state),
      readPaths: old.map((file) => file.path),
      isBlindAppend: false,
      changesData: false,
      files: adds.map((add) => toDataFile(add, at)),
      actions: [
        { commitInfo: optimizeInfo(at) },
        ...old.map((file) => ({ remove: toRemove(file, at, false) })),
        ...adds.map((add) => ({ add })),
      ],
      removedRows,
    },
    randomState: random.state(),
    nextOrderId: state.nextOrderId,
    summary: [
      {
        type: 'optimized',
        filesRemoved: old.length,
        filesAdded: adds.length,
        bytesWritten,
        costMs: rewriteCostMs(costOfReading(state, old), bytesWritten),
      },
    ],
  };
}

/** Same order as Delta: ascending size, and a file that does not fit starts a new bin. */
function packBins(files: readonly AddFile[], target: number): AddFile[][] {
  const bins: AddFile[][] = [];
  let bin: AddFile[] = [];
  let binSize = 0;
  for (const file of files.toSorted((a, b) => a.size - b.size)) {
    if (binSize + file.size > target && bin.length > 0) {
      bins.push(bin);
      bin = [];
      binSize = 0;
    }
    bin.push(file);
    binSize += file.size;
  }
  return bin.length > 0 ? [...bins, bin] : bins;
}

type Merged = { readonly dataBytes: number; readonly stats: FileStats };

/** The new file covers the ranges of all the old ones. */
function mergeFiles(files: readonly AddFile[]): Merged {
  const minValues: Record<string, string | number> = {};
  const maxValues: Record<string, string | number> = {};
  const nullCount: Record<string, number> = {};
  for (const file of files) {
    const stats = statsOf(file);
    if (stats === null) continue;
    for (const [column, value] of Object.entries(stats.minValues)) {
      const known = minValues[column];
      if (known === undefined || value < known) minValues[column] = value;
    }
    for (const [column, value] of Object.entries(stats.maxValues)) {
      const known = maxValues[column];
      if (known === undefined || value > known) maxValues[column] = value;
    }
    for (const [column, count] of Object.entries(stats.nullCount)) {
      nullCount[column] = (nullCount[column] ?? 0) + count;
    }
  }
  return {
    dataBytes: sum(files, (file) => dataBytes(file, visibleRows(file))),
    stats: { numRecords: sum(files, visibleRows), minValues, maxValues, nullCount },
  };
}

/** Bytes that a number of the file's rows take up, without the fixed cost per file. */
function dataBytes(file: AddFile, rows: number): number {
  const physical = statsOf(file)?.numRecords ?? 0;
  const bytes = Math.max(0, file.size - SIMULATED_BYTES_PER_FILE);
  return physical === 0 ? bytes : Math.round((bytes * rows) / physical);
}

/**
 * Every file that holds a matching row is read and rewritten in full (copy-on-write).
 * That is the default in open-source Delta: https://docs.delta.io/delta-deletion-vectors/
 */
function prepareChange(state: TableState, input: WriteOf<'delete' | 'update'>, at: number): Prepared {
  const { filter } = input;
  const { column } = filter;
  if (!isNumberColumn(column) || typeof filter.min !== 'number' || typeof filter.max !== 'number' || filter.min > filter.max) {
    return failure(
      'INVALID_FILTER',
      `This simulation needs a number range on one of: ${Object.keys(NUMBER_COLUMNS).join(', ')}.`,
    );
  }

  const operation = input.kind === 'delete' ? 'DELETE' : 'UPDATE';
  const random = createRandom(state.randomState);
  const candidates = replay(state.log, latestVersion(state)).filter((file) => !canSkip(file, filter));
  const matches = countMatches(state, candidates, filter);

  const removes: RemoveFile[] = [];
  const adds: AddFile[] = [];
  const removedRows: Record<string, readonly Filter[]> = {};
  let rows = 0;

  for (const { file, stats, matched } of matches) {
    if (matched === 0) continue;
    rows += matched;
    removes.push(toRemove(file, at, true));
    const rowsAfter = operation === 'DELETE' ? visibleRows(file) - matched : visibleRows(file);
    if (rowsAfter === 0) continue;
    const add = makeFile(random, {
      index: adds.length,
      size: SIMULATED_BYTES_PER_FILE + dataBytes(file, rowsAfter),
      at,
      stats: { ...(operation === 'DELETE' ? trimBounds(stats, filter) : touchDate(stats, at)), numRecords: rowsAfter },
      dataChange: true,
    });
    adds.push(add);
    const gone = state.removedRows[file.path] ?? [];
    const known = operation === 'DELETE' ? [...gone, filter] : gone;
    if (known.length > 0) removedRows[add.path] = known;
  }
  if (rows === 0) return { ok: false, event: { type: 'nothingToChange' } };

  const bytesWritten = sum(adds, (add) => add.size);
  return {
    ok: true,
    write: {
      operation,
      readVersion: latestVersion(state),
      readPaths: candidates.map((file) => file.path),
      isBlindAppend: false,
      changesData: true,
      files: adds.map((add) => toDataFile(add, at)),
      actions: [
        { commitInfo: changeInfo(at, operation, describeFilter(filter)) },
        ...removes.map((remove): LogAction => ({ remove })),
        ...adds.map((add): LogAction => ({ add })),
      ],
      removedRows,
    },
    randomState: random.state(),
    nextOrderId: state.nextOrderId,
    summary: [
      {
        type: 'rowsChanged',
        operation,
        rows,
        filesTouched: removes.length,
        bytesWritten,
        costMs: rewriteCostMs(costOfReading(state, candidates), bytesWritten),
      },
    ],
  };
}

/**
 * INVENTED: rows are spread evenly over each file's range. Running totals are rounded,
 * not each file, so small shares in many files still add up to whole rows.
 */
function countMatches(state: TableState, files: readonly AddFile[], filter: Filter) {
  let exact = 0;
  let counted = 0;
  return files.flatMap((file) => {
    const stats = statsOf(file);
    const { column } = filter;
    if (stats === null || !isNumberColumn(column)) return [];
    const alreadyGone = (state.removedRows[file.path] ?? []).some(
      (gone) => gone.column === column && gone.min <= filter.min && gone.max >= filter.max,
    );
    if (alreadyGone) return [];
    const low = toUnits(column, stats.minValues[column]);
    const high = toUnits(column, stats.maxValues[column]);
    const overlap =
      Math.min(high, toUnits(column, filter.max)) - Math.max(low, toUnits(column, filter.min)) + 1;
    exact += (stats.numRecords * Math.max(0, overlap)) / (high - low + 1);
    const matched = Math.min(visibleRows(file), Math.round(exact) - counted);
    counted = Math.round(exact);
    return [{ file, stats, matched }];
  });
}

/** After a delete that covers one end of the range, the rewritten file starts or ends later. */
function trimBounds(stats: FileStats, filter: Filter): FileStats {
  const { column } = filter;
  if (!isNumberColumn(column)) return stats;
  const low = toUnits(column, stats.minValues[column]);
  const high = toUnits(column, stats.maxValues[column]);
  const from = toUnits(column, filter.min);
  const to = toUnits(column, filter.max);
  return withBounds(stats, column, from <= low && to < high ? to + 1 : low, to >= high && from > low ? from - 1 : high);
}

function withBounds(stats: FileStats, column: keyof typeof NUMBER_COLUMNS, low: number, high: number): FileStats {
  return {
    ...stats,
    minValues: { ...stats.minValues, [column]: fromUnits(column, low) },
    maxValues: { ...stats.maxValues, [column]: fromUnits(column, high) },
  };
}

/** The sample UPDATE sets `order_date` to today. */
function touchDate(stats: FileStats, at: number): FileStats {
  return { ...stats, maxValues: { ...stats.maxValues, order_date: dateText(at) } };
}

/** Whole steps of the column, so 12.34 becomes 1234 and the sums stay exact. */
function toUnits(column: keyof typeof NUMBER_COLUMNS, value: string | number | undefined): number {
  return Math.round(Number(value ?? 0) / NUMBER_COLUMNS[column]);
}

function fromUnits(column: keyof typeof NUMBER_COLUMNS, units: number): number {
  return column === 'amount' ? units / 100 : units;
}

/** Cost of reading some files at the latest version, log included. */
function costOfReading(state: TableState, files: readonly AddFile[]) {
  return queryCost({
    ...logWork(state, latestVersion(state)),
    filesScanned: files.length,
    bytesRead: sum(files, (file) => file.size),
    filesWithDeletionVector: files.filter((file) => file.deletionVector).length,
  });
}

/**
 * A reader starts from the newest checkpoint that is not newer than the version it
 * wants, then replays the commits after it.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#checkpoints
 */
export function logWork(state: TableState, version: number) {
  const checkpointVersion = state.checkpoints.findLast((checkpoint) => checkpoint <= version) ?? null;
  return {
    checkpointVersion,
    usesCheckpoint: checkpointVersion !== null,
    commitsReplayed: checkpointVersion === null ? version + 1 : version - checkpointVersion,
  };
}

function toRemove(file: AddFile, at: number, dataChange: boolean): RemoveFile {
  return { path: file.path, dataChange, deletionTimestamp: at };
}

function toDataFile({ path, size }: AddFile, at: number): DataFile {
  return { path, size, createdAt: at };
}

export function sum<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

function isPositiveWhole(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}
