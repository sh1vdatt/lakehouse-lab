import { appendInfo, changeInfo, optimizeInfo, reorgInfo } from './commitInfo';
import { queryCost, rewriteCostMs } from './cost';
import { deletionVectorPath, replay, statsOf, visibleRows } from './log';
import { createRandom } from './random';
import {
  dateText,
  isNumberColumn,
  makeAddFile,
  makeFile,
  NUMBER_COLUMNS,
  SIMULATED_BYTES_PER_FILE,
} from './sampleData';
import type { NumberColumn } from './sampleData';
import { canSkip, describeFilter } from './skipping';
import type {
  Action,
  AddFile,
  DataFile,
  DeletionVector,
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
      return prepareOptimize(state, input, at);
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
      actions: [
        { commitInfo: appendInfo(at) },
        ...(txn === undefined ? [] : [{ txn: { ...txn, lastUpdated: at } }]),
        ...adds.map((add) => ({ add })),
      ],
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

/** Open-source Delta also rewrites files when more than 5% of their rows are deleted. */
const MAX_DELETED_ROWS_RATIO = 0.05;

/**
 * - Bin-packing: files under the minimum size, smallest first, fill bins up to the
 *   target. A bin with one file is left alone, so a second run finds nothing to do.
 * - Z-order: rewrites every file each time, into floor(total bytes / target) files.
 * - REORG (purge): rewrites every file that has deleted rows, even if it is alone.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/commands/OptimizeTableCommand.scala
 * https://docs.delta.io/optimizations-oss/
 *
 * The data does not change, so every action has `dataChange: false`.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
 */
function prepareOptimize(state: TableState, input: WriteOf<'optimize'>, at: number): Prepared {
  const zOrderBy = input.zOrderBy ?? [];
  if (zOrderBy.length > 2 || !zOrderBy.every(isNumberColumn) || new Set(zOrderBy).size !== zOrderBy.length) {
    return failure(
      'INVALID_COLUMN',
      `This simulation can Z-order by one or two of: ${Object.keys(NUMBER_COLUMNS).join(', ')}.`,
    );
  }

  const { optimizeMinFileSize: minSize, optimizeTargetFileSize: target } = state.settings;
  const active = replay(state.log, latestVersion(state));
  const random = createRandom(state.randomState);
  const isZOrder = zOrderBy.length > 0;
  const purge = input.purge === true;

  const deletedRatio = (file: AddFile) =>
    (file.deletionVector?.cardinality ?? 0) / Math.max(1, statsOf(file)?.numRecords ?? 1);
  const candidates = isZOrder
    ? active
    : active.filter((file) =>
        purge ? deletedRatio(file) > 0 : file.size < minSize || deletedRatio(file) > MAX_DELETED_ROWS_RATIO,
      );
  const bins = isZOrder
    ? [candidates].filter((bin) => bin.length > 0)
    : packBins(candidates, target).filter((bin) => bin.length > 1 || (purge && bin.length === 1));
  if (bins.length === 0) return { ok: false, event: { type: 'nothingToOptimize' } };

  const old = bins.flat();
  const adds: AddFile[] = [];
  const removedRows: Record<string, readonly Filter[]> = {};
  for (const bin of bins) {
    const merged = mergeFiles(bin, state.removedRows);
    const pieces = isZOrder
      ? splitByColumns(merged, zOrderBy, Math.max(1, Math.floor(sum(bin, (file) => file.size) / target)))
      : [merged];
    const gone = bin.flatMap((file) => state.removedRows[file.path] ?? []);
    for (const piece of pieces) {
      const add = makeFile(random, {
        index: adds.length,
        size: SIMULATED_BYTES_PER_FILE + piece.dataBytes,
        at,
        stats: piece.stats,
        dataChange: false,
      });
      adds.push(add);
      if (gone.length > 0) removedRows[add.path] = gone;
    }
  }

  const bytesWritten = sum(adds, (add) => add.size);
  return {
    ok: true,
    write: {
      operation: purge ? 'REORG' : 'OPTIMIZE',
      readVersion: latestVersion(state),
      readPaths: old.map((file) => file.path),
      isBlindAppend: false,
      changesData: false,
      files: adds.map((add) => toDataFile(add, at)),
      actions: [
        { commitInfo: purge ? reorgInfo(at) : optimizeInfo(at, zOrderBy) },
        ...adds.map((add) => ({ add })),
        ...old.map((file) => ({ remove: toRemove(file, at, false) })),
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

/** Simplification: deleted rows free up their share of the bytes. */
function mergeFiles(files: readonly AddFile[], removedRows: TableState['removedRows']): Merged {
  const minValues: Record<string, string | number> = {};
  const maxValues: Record<string, string | number> = {};
  const nullCount: Record<string, number> = {};
  for (const file of files) {
    const original = statsOf(file);
    if (original === null) continue;
    const stats = trimBounds(original, removedRows[file.path] ?? []);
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
 * INVENTED: values are spread evenly. One column gives each file its own slice of the
 * range. Two columns split the files into a grid, so each column gets fewer slices.
 * Real Z-order interleaves the bits of the values, with the same trade-off:
 * https://docs.delta.io/optimizations-oss/#z-ordering-multi-dimensional-clustering
 */
function splitByColumns(merged: Merged, columns: readonly string[], count: number): Merged[] {
  const [first, second] = columns;
  const secondCount = second === undefined ? 1 : largestDivisorUpToRoot(count);
  const firstCount = count / secondCount;
  const { numRecords } = merged.stats;

  return Array.from({ length: count }, (_, index) => {
    const minValues = { ...merged.stats.minValues };
    const maxValues = { ...merged.stats.maxValues };
    const slice = (column: string | undefined, part: number, parts: number) => {
      if (column === undefined || !isNumberColumn(column)) return;
      const low = toUnits(column, minValues[column]);
      const span = toUnits(column, maxValues[column]) - low + 1;
      const start = low + Math.floor((span * part) / parts);
      const end = low + Math.floor((span * (part + 1)) / parts) - 1;
      minValues[column] = fromUnits(column, start);
      maxValues[column] = fromUnits(column, Math.max(start, end));
    };
    slice(first, Math.floor(index / secondCount), firstCount);
    slice(second, index % secondCount, secondCount);
    return {
      dataBytes: share(merged.dataBytes, index, count),
      stats: {
        numRecords: share(numRecords, index, count),
        minValues,
        maxValues,
        nullCount: Object.fromEntries(
          Object.entries(merged.stats.nullCount).map(([column, nulls]) => [column, share(nulls, index, count)]),
        ),
      },
    };
  });
}

/** Splits a whole number into parts that add up to it exactly. */
function share(total: number, index: number, count: number): number {
  return Math.floor((total * (index + 1)) / count) - Math.floor((total * index) / count);
}

function largestDivisorUpToRoot(value: number): number {
  for (let divisor = Math.floor(Math.sqrt(value)); divisor > 1; divisor--) {
    if (value % divisor === 0) return divisor;
  }
  return 1;
}

/** Invented. Real vectors are compressed bitmaps, so the size depends on the rows. */
const SIMULATED_DELETION_VECTOR_BYTES = 1_000;

/**
 * Without deletion vectors, every file that holds a matching row is rewritten. With them,
 * the data file stays and a small vector marks the rows.
 * https://docs.delta.io/delta-deletion-vectors/
 *
 * The same path may be removed and added in one commit if the vector ids differ.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
 *
 * The vectors of one commit share a file, each at its own offset. (Real Delta starts a
 * second file at about 2 MB of vectors, `deletionVectors.packing.targetSize`.)
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#deletion-vector-files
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
  const files: DataFile[] = [];
  const removedRows: Record<string, readonly Filter[]> = {};
  let rows = 0;
  let vectors = 0;
  const vectorFile = random.guid();
  const addFile = (size: number, stats: FileStats): AddFile => {
    const add = makeFile(random, { index: adds.length, size, at, stats, dataChange: true });
    adds.push(add);
    files.push(toDataFile(add, at));
    return add;
  };

  for (const { file, stats, matched } of matches) {
    if (matched === 0) continue;
    rows += matched;
    removes.push(toRemove(file, at, true));
    const gone = [...(state.removedRows[file.path] ?? []), filter];
    const kept = visibleRows(file) - matched;

    if (!state.settings.deletionVectors) {
      const rowsAfter = operation === 'DELETE' ? kept : visibleRows(file);
      if (rowsAfter === 0) continue;
      const add = addFile(SIMULATED_BYTES_PER_FILE + dataBytes(file, rowsAfter), {
        ...(operation === 'DELETE' ? trimBounds(stats, gone) : touchDate(stats, at)),
        numRecords: rowsAfter,
      });
      const known = operation === 'DELETE' ? gone : state.removedRows[file.path];
      if (known !== undefined) removedRows[add.path] = known;
      continue;
    }

    if (kept > 0) {
      const deletionVector: DeletionVector = {
        storageType: 'u',
        pathOrInlineDv: vectorFile,
        offset: 1 + vectors * SIMULATED_DELETION_VECTOR_BYTES,
        sizeInBytes: SIMULATED_DELETION_VECTOR_BYTES,
        cardinality: (file.deletionVector?.cardinality ?? 0) + matched,
      };
      vectors += 1;
      adds.push({
        ...file,
        dataChange: true,
        // `numRecords` stays the physical count. The bounds may now be too wide.
        // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#per-file-statistics
        stats: JSON.stringify({ ...stats, tightBounds: false }),
        deletionVector,
      });
      removedRows[file.path] = gone;
    }
    if (operation === 'UPDATE') {
      addFile(SIMULATED_BYTES_PER_FILE + dataBytes(file, matched), {
        ...touchDate(clampBounds(stats, filter), at, true),
        numRecords: matched,
      });
    }
  }
  if (rows === 0) return { ok: false, event: { type: 'nothingToChange' } };
  if (vectors > 0) {
    files.push({
      path: deletionVectorPath({ pathOrInlineDv: vectorFile }),
      size: vectors * SIMULATED_DELETION_VECTOR_BYTES,
      createdAt: at,
      kind: 'deletionVector',
    });
  }

  const bytesWritten = sum(files, (file) => file.size);
  return {
    ok: true,
    write: {
      operation,
      readVersion: latestVersion(state),
      readPaths: candidates.map((file) => file.path),
      isBlindAppend: false,
      changesData: true,
      files,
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

type Range = { readonly low: number; readonly high: number };

/** The ranges of a column that earlier writes took out of a file, in order and joined where they touch. */
function goneRanges(filters: readonly Filter[], column: NumberColumn): Range[] {
  const ranges = filters
    .filter((filter) => filter.column === column)
    .map((filter) => ({ low: toUnits(column, filter.min), high: toUnits(column, filter.max) }))
    .sort((a, b) => a.low - b.low);
  const joined: Range[] = [];
  for (const range of ranges) {
    const last = joined.at(-1);
    if (last === undefined || range.low > last.high + 1) joined.push(range);
    else joined[joined.length - 1] = { low: last.low, high: Math.max(last.high, range.high) };
  }
  return joined;
}

/** How many steps of a range are still in the file. */
function stepsLeft({ low, high }: Range, gone: readonly Range[]): number {
  const steps = (from: number, to: number) => Math.max(0, to - from + 1);
  return steps(low, high) - sum(gone, (range) => steps(Math.max(low, range.low), Math.min(high, range.high)));
}

/**
 * INVENTED: the rows that are left are spread evenly over what is left of each file's
 * range. Running totals are rounded, not each file, so a filter for one `order_id` finds
 * one row in the whole table even after Z-order has mixed the ids over many files.
 */
function countMatches(state: TableState, files: readonly AddFile[], filter: Filter) {
  let exact = 0;
  let counted = 0;
  return files.flatMap((file) => {
    const stats = statsOf(file);
    const { column } = filter;
    if (stats === null || !isNumberColumn(column)) return [];
    const gone = goneRanges(state.removedRows[file.path] ?? [], column);
    const whole = { low: toUnits(column, stats.minValues[column]), high: toUnits(column, stats.maxValues[column]) };
    const wanted = {
      low: Math.max(whole.low, toUnits(column, filter.min)),
      high: Math.min(whole.high, toUnits(column, filter.max)),
    };
    exact += (visibleRows(file) * stepsLeft(wanted, gone)) / Math.max(1, stepsLeft(whole, gone));
    const matched = Math.min(visibleRows(file), Math.round(exact) - counted);
    counted = Math.round(exact);
    return [{ file, stats, matched }];
  });
}

/** When one end of a range is gone, the rewritten file starts later or ends earlier. */
function trimBounds(stats: FileStats, filters: readonly Filter[]): FileStats {
  return [...new Set(filters.map((filter) => filter.column))].filter(isNumberColumn).reduce((trimmed, column) => {
    const gone = goneRanges(filters, column);
    const low = toUnits(column, stats.minValues[column]);
    const high = toUnits(column, stats.maxValues[column]);
    const atStart = gone.find((range) => range.low <= low && range.high >= low);
    const atEnd = gone.find((range) => range.low <= high && range.high >= high);
    const from = atStart ? atStart.high + 1 : low;
    const to = atEnd ? atEnd.low - 1 : high;
    return from <= to ? withBounds(trimmed, column, from, to) : trimmed;
  }, stats);
}

function clampBounds(stats: FileStats, filter: Filter): FileStats {
  const { column } = filter;
  if (!isNumberColumn(column)) return stats;
  return withBounds(
    stats,
    column,
    Math.max(toUnits(column, stats.minValues[column]), toUnits(column, filter.min)),
    Math.min(toUnits(column, stats.maxValues[column]), toUnits(column, filter.max)),
  );
}

function withBounds(stats: FileStats, column: NumberColumn, low: number, high: number): FileStats {
  return {
    ...stats,
    minValues: { ...stats.minValues, [column]: fromUnits(column, low) },
    maxValues: { ...stats.maxValues, [column]: fromUnits(column, high) },
  };
}

/** The sample UPDATE sets `order_date` to today. */
function touchDate(stats: FileStats, at: number, everyRow = false): FileStats {
  const today = dateText(at);
  return {
    ...stats,
    minValues: everyRow ? { ...stats.minValues, order_date: today } : stats.minValues,
    maxValues: { ...stats.maxValues, order_date: today },
  };
}

/** Whole steps of the column, so 12.34 becomes 1234 and the sums stay exact. */
function toUnits(column: NumberColumn, value: string | number | undefined): number {
  return Math.round(Number(value ?? 0) / NUMBER_COLUMNS[column]);
}

function fromUnits(column: NumberColumn, units: number): number {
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
  return {
    path: file.path,
    dataChange,
    deletionTimestamp: at,
    ...(file.deletionVector ? { deletionVector: file.deletionVector } : {}),
  };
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
