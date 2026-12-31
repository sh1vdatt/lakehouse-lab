import { appendInfo, createTableInfo } from './commitInfo';
import { queryCost } from './cost';
import { commitFileName, replay, rowsIn } from './log';
import { createRandom } from './random';
import { makeAddFile, SCHEMA_STRING } from './sampleData';
import { DEFAULT_SETTINGS, tableProperties } from './settings';
import { canSkip } from './skipping';
import type {
  Action,
  ApplyResult,
  Commit,
  DataFile,
  EngineEvent,
  ErrorCode,
  LogAction,
  TableSettings,
  TableState,
} from './types';

type ActionOf<T extends Action['type']> = Extract<Action, { type: T }>;

export function createInitialState(seed: number, settings: Partial<TableSettings> = {}): TableState {
  return {
    randomState: seed >>> 0,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    disk: [],
    log: [],
    checkpoints: [],
    nextOrderId: 1,
  };
}

/** The engine's only entry point. It never changes the state it is given. */
export function apply(state: TableState, action: Action): ApplyResult {
  if (action.type === 'createTable') return createTable(state, action);
  if (state.log.length === 0) {
    return fail(state, 'TABLE_NOT_FOUND', 'The table does not exist yet. Create it first.');
  }
  switch (action.type) {
    case 'append':
      return append(state, action);
    case 'read':
      return read(state, action);
  }
}

function createTable(state: TableState, action: ActionOf<'createTable'>): ApplyResult {
  if (state.log.length > 0) {
    return fail(state, 'TABLE_EXISTS', 'The table already exists.');
  }
  const random = createRandom(state.randomState);
  const configuration = tableProperties(state.settings);
  return addCommit({ ...state, randomState: random.state() }, [
    { commitInfo: createTableInfo(action.at, configuration) },
    // Reader 1 and writer 2 is the protocol's own example, and needs no table features.
    // Fabric, Databricks and open-source Delta may choose other defaults.
    // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#protocol-evolution
    { protocol: { minReaderVersion: 1, minWriterVersion: 2 } },
    // The first version of a table must contain a metaData action.
    // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#change-metadata
    {
      metaData: {
        id: random.guid(),
        name: action.name,
        format: { provider: 'parquet', options: {} },
        schemaString: SCHEMA_STRING,
        partitionColumns: [],
        configuration,
        createdTime: action.at,
      },
    },
  ]);
}

/** The files reach storage first. Then one commit makes them visible. */
function append(state: TableState, action: ActionOf<'append'>): ApplyResult {
  const { at, fileCount, rowsPerFile, bytesPerRow, fullRange } = action;
  if (!isPositiveWhole(fileCount) || !isPositiveWhole(rowsPerFile)) {
    return fail(
      state,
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
  const files: DataFile[] = adds.map(({ path, size }) => ({ path, size, createdAt: at }));
  const withFiles: TableState = {
    ...state,
    randomState: random.state(),
    nextOrderId: state.nextOrderId + fileCount * rowsPerFile,
    disk: [...state.disk, ...files],
  };
  // The commit file is the unit of atomicity, so readers see all of the files or none.
  // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries
  const result = addCommit(withFiles, [{ commitInfo: appendInfo(at) }, ...adds.map((add) => ({ add }))]);
  const written = files.map((file): EngineEvent => ({ type: 'fileWritten', file }));
  return { state: result.state, events: [...written, ...result.events] };
}

/**
 * Takes the next version number, starting at 0. Open-source Delta then writes a
 * checkpoint when the version is above 0 and divisible by `delta.checkpointInterval`.
 * The protocol itself sets no interval.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/DeltaConfig.scala
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#checkpoints
 */
function addCommit(state: TableState, actions: readonly LogAction[]): ApplyResult {
  const version = (state.log.at(-1)?.version ?? -1) + 1;
  const commit: Commit = { version, fileName: commitFileName(version), actions };
  const hasCheckpoint = version > 0 && version % state.settings.checkpointInterval === 0;
  return {
    state: {
      ...state,
      log: [...state.log, commit],
      checkpoints: hasCheckpoint ? [...state.checkpoints, version] : state.checkpoints,
    },
    events: [
      {
        type: 'committed',
        version,
        fileName: commit.fileName,
        addedPaths: actions.flatMap((action) => ('add' in action ? [action.add.path] : [])),
      },
      ...(hasCheckpoint ? [{ type: 'checkpointWritten', version } as const] : []),
    ],
  };
}

function read(state: TableState, action: ActionOf<'read'>): ApplyResult {
  const latest = state.log.at(-1)?.version ?? 0;
  const version = action.version ?? latest;
  if (!state.log.some((commit) => commit.version === version)) {
    return fail(state, 'VERSION_NOT_FOUND', `Version ${version} does not exist. The latest version is ${latest}.`);
  }

  const activeFiles = replay(state.log, version);
  const { filter } = action;
  const scanned = filter === undefined ? activeFiles : activeFiles.filter((file) => !canSkip(file, filter));
  const skipped = filter === undefined ? [] : activeFiles.filter((file) => canSkip(file, filter));

  const { checkpointVersion, usesCheckpoint, commitsReplayed } = logWork(state, version);
  // Simplification: a scanned file is read in full. Real engines read only the columns
  // and row groups they need.
  const bytesRead = sum(scanned, (file) => file.size);
  return {
    state,
    events: [
      {
        type: 'readCompleted',
        version,
        activeFiles,
        scannedPaths: scanned.map((file) => file.path),
        skippedPaths: skipped.map((file) => file.path),
        filesScanned: scanned.length,
        filesSkipped: skipped.length,
        bytesRead,
        rows: sum(activeFiles, rowsIn),
        checkpointVersion,
        commitsReplayed,
        cost: queryCost({ usesCheckpoint, commitsReplayed, filesScanned: scanned.length, bytesRead }),
      },
    ],
  };
}

/**
 * A reader starts from the newest checkpoint that is not newer than the version it
 * wants, then replays the commits after it.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#checkpoints
 */
function logWork(state: TableState, version: number) {
  const checkpointVersion = state.checkpoints.findLast((checkpoint) => checkpoint <= version) ?? null;
  return {
    checkpointVersion,
    usesCheckpoint: checkpointVersion !== null,
    commitsReplayed: checkpointVersion === null ? version + 1 : version - checkpointVersion,
  };
}

function fail(state: TableState, code: ErrorCode, message: string): ApplyResult {
  return { state, events: [{ type: 'error', code, message }] };
}

function sum<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

function isPositiveWhole(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}
