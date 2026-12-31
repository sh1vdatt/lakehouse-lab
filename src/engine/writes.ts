import { appendInfo, optimizeInfo } from './commitInfo';
import { queryCost, rewriteCostMs } from './cost';
import { replay, statsOf, visibleRows } from './log';
import { createRandom } from './random';
import { makeAddFile, makeFile, SIMULATED_BYTES_PER_FILE } from './sampleData';
import type {
  Action,
  AddFile,
  DataFile,
  EngineEvent,
  ErrorCode,
  FileStats,
  OpenWrite,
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
  }
}

function latestVersion(state: TableState): number {
  return state.log.at(-1)?.version ?? -1;
}

function prepareAppend(state: TableState, input: WriteOf<'append'>, at: number): Prepared {
  const { fileCount, rowsPerFile, bytesPerRow, fullRange } = input;
  if (!isPositiveWhole(fileCount) || !isPositiveWhole(rowsPerFile)) {
    return failure(
      'INVALID_APPEND',
      `An append needs at least one file and one row per file, in whole numbers. Got ${fileCount} files and ${rowsPerFile} rows per file.`,
    );
  }

  const random = createRandom(state.randomState);
  const adds = Array.from({ length: fileCount }, (_, index) =>
    makeAddFile(random, {
      index,
      firstOrderId: state.nextOrderId + index * rowsPerFile,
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
      files: adds.map((add) => toDataFile(add, at)),
      actions: [{ commitInfo: appendInfo(at) }, ...adds.map((add) => ({ add }))],
    },
    randomState: random.state(),
    nextOrderId: state.nextOrderId + fileCount * rowsPerFile,
    summary: [],
  };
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
  const adds = bins.map((bin, index) => {
    const { dataBytes, stats } = mergeFiles(bin);
    return makeFile(random, { index, size: SIMULATED_BYTES_PER_FILE + dataBytes, at, stats, dataChange: false });
  });

  const bytesWritten = sum(adds, (add) => add.size);
  return {
    ok: true,
    write: {
      operation: 'OPTIMIZE',
      readVersion: latestVersion(state),
      files: adds.map((add) => toDataFile(add, at)),
      actions: [
        { commitInfo: optimizeInfo(at) },
        ...old.map(({ path }) => ({ remove: { path, dataChange: false, deletionTimestamp: at } })),
        ...adds.map((add) => ({ add })),
      ],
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
    dataBytes: sum(files, (file) => Math.max(0, file.size - SIMULATED_BYTES_PER_FILE)),
    stats: { numRecords: sum(files, visibleRows), minValues, maxValues, nullCount },
  };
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

function toDataFile({ path, size }: AddFile, at: number): DataFile {
  return { path, size, createdAt: at };
}

export function sum<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

function isPositiveWhole(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}
