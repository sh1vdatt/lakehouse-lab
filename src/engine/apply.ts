import { createTableInfo } from './commitInfo';
import { findConflict } from './conflicts';
import { queryCost } from './cost';
import { commitFileName, commitTime, deletionVectorPath, replay, visibleRows } from './log';
import { createRandom } from './random';
import { SCHEMA_STRING } from './sampleData';
import { DAY_MS, DEFAULT_SETTINGS, tableProperties } from './settings';
import { canSkip } from './skipping';
import type {
  Action,
  ApplyResult,
  Commit,
  EngineEvent,
  ErrorCode,
  LogAction,
  OpenWrite,
  Protocol,
  TableSettings,
  TableState,
} from './types';
import { filesToVacuum } from './vacuum';
import { logWork, prepareWrite, sum, toWriteInput } from './writes';

type ActionOf<T extends Action['type']> = Extract<Action, { type: T }>;

export function createInitialState(seed: number, settings: Partial<TableSettings> = {}): TableState {
  return {
    randomState: seed >>> 0,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    disk: [],
    vacuumed: [],
    log: [],
    checkpoints: [],
    openWrites: [],
    nextOrderId: 1,
    removedRows: {},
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
    case 'optimize':
    case 'delete':
    case 'update':
      return writeAndCommit(state, action);
    case 'read':
      return read(state, action);
    case 'vacuum':
      return vacuum(state, action);
    case 'beginWrite':
      return beginWrite(state, action);
    case 'commitWrite':
      return commitWrite(state, action);
    case 'crashWrite':
      return crashWrite(state, action);
  }
}

function createTable(state: TableState, action: ActionOf<'createTable'>): ApplyResult {
  if (state.log.length > 0) {
    return fail(state, 'TABLE_EXISTS', 'The table already exists.');
  }
  const random = createRandom(state.randomState);
  const configuration = tableProperties(state.settings);
  return addCommit({ ...state, randomState: random.state() }, 'CREATE TABLE', 0, [
    { commitInfo: createTableInfo(action.at, configuration) },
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
    { protocol: protocolFor(state.settings) },
  ]);
}

/**
 * Reader 1 and writer 2 is the protocol's own example, and needs no table features.
 * Deletion vectors need reader 3 and writer 7, with the feature in both lists. From
 * writer 7 on, the features of writer 2 must be named too: `appendOnly` and `invariants`.
 * Fabric, Databricks and open-source Delta may choose other defaults.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#protocol-evolution
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#table-features
 */
function protocolFor(settings: TableSettings): Protocol {
  if (!settings.deletionVectors) return { minReaderVersion: 1, minWriterVersion: 2 };
  return {
    minReaderVersion: 3,
    minWriterVersion: 7,
    readerFeatures: ['deletionVectors'],
    writerFeatures: ['deletionVectors', 'appendOnly', 'invariants'],
  };
}

/** An ordinary write: the files reach storage, then one commit makes them visible. */
function writeAndCommit(
  state: TableState,
  action: ActionOf<'append' | 'optimize' | 'delete' | 'update'>,
): ApplyResult {
  const prepared = prepareWrite(state, toWriteInput(action), action.at);
  if (!prepared.ok) return { state, events: [prepared.event] };
  const { write, randomState, nextOrderId, summary } = prepared;
  const withFiles: TableState = {
    ...state,
    randomState,
    nextOrderId,
    disk: [...state.disk, ...write.files],
  };
  // The commit file is the unit of atomicity, so readers see all of the files or none.
  // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries
  const result = commitOpenWrite(withFiles, write);
  return { state: result.state, events: [...written(write), ...result.events, ...summary] };
}

function beginWrite(state: TableState, action: ActionOf<'beginWrite'>): ApplyResult {
  const { id } = action;
  if (state.openWrites.some((write) => write.id === id)) {
    return fail(state, 'WRITE_EXISTS', `A write called "${id}" is already running.`);
  }
  const prepared = prepareWrite(state, action.write, action.at);
  if (!prepared.ok) return { state, events: [prepared.event] };
  const write: OpenWrite = { id, ...prepared.write };
  return {
    state: {
      ...state,
      randomState: prepared.randomState,
      nextOrderId: prepared.nextOrderId,
      disk: [...state.disk, ...write.files],
      openWrites: [...state.openWrites, write],
    },
    events: [{ type: 'writeStarted', id, readVersion: write.readVersion }, ...written(write)],
  };
}

/**
 * Writers read, write files, then validate and commit. A write that finds no conflict
 * with the commits that got in first simply takes the next version number.
 * https://docs.delta.io/concurrency-control/
 */
function commitWrite(state: TableState, action: ActionOf<'commitWrite'>): ApplyResult {
  const write = state.openWrites.find(({ id }) => id === action.id);
  if (write === undefined) return writeNotFound(state, action.id);
  const closed = closeWrite(state, action.id);
  const conflict = findConflict(write, state.log);
  if (conflict !== null) {
    return {
      state: closed,
      events: [
        { type: 'conflict', id: write.id, ...conflict, paths: write.files.map((file) => file.path) },
      ],
    };
  }
  return commitOpenWrite(closed, write, action.at);
}

function crashWrite(state: TableState, action: ActionOf<'crashWrite'>): ApplyResult {
  const write = state.openWrites.find(({ id }) => id === action.id);
  if (write === undefined) return writeNotFound(state, action.id);
  return {
    state: closeWrite(state, action.id),
    events: [{ type: 'writeCrashed', id: write.id, paths: write.files.map((file) => file.path) }],
  };
}

function closeWrite(state: TableState, id: string): TableState {
  return { ...state, openWrites: state.openWrites.filter((write) => write.id !== id) };
}

function commitOpenWrite(state: TableState, write: Omit<OpenWrite, 'id'>, at?: number): ApplyResult {
  const overtaken = (state.log.at(-1)?.version ?? -1) - write.readVersion;
  const actions = at === undefined ? write.actions : write.actions.map((action) => stamp(action, at));
  return addCommit(
    { ...state, removedRows: { ...state.removedRows, ...write.removedRows } },
    write.operation,
    overtaken,
    actions,
  );
}

/** A write that committed later than it started: the log carries the commit time. */
function stamp(action: LogAction, at: number): LogAction {
  if ('commitInfo' in action) return { commitInfo: { ...action.commitInfo, timestamp: at } };
  if ('remove' in action) return { remove: { ...action.remove, deletionTimestamp: at } };
  return action;
}

/**
 * Takes the next version number, starting at 0. Open-source Delta then writes a
 * checkpoint when the version is above 0 and divisible by `delta.checkpointInterval`.
 * The protocol itself sets no interval.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/DeltaConfig.scala
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#checkpoints
 */
function addCommit(
  state: TableState,
  operation: string,
  commitsOvertaken: number,
  actions: readonly LogAction[],
): ApplyResult {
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
        operation,
        addedPaths: actions.flatMap((action) => ('add' in action ? [action.add.path] : [])),
        removedPaths: actions.flatMap((action) => ('remove' in action ? [action.remove.path] : [])),
        commitsOvertaken,
      },
      ...(hasCheckpoint ? [{ type: 'checkpointWritten', version } as const] : []),
    ],
  };
}

function read(state: TableState, action: ActionOf<'read'>): ApplyResult {
  const latest = state.log.at(-1)?.version ?? 0;
  const version = action.version ?? latest;
  const commit = state.log.find((entry) => entry.version === version);
  if (commit === undefined) {
    return fail(state, 'VERSION_NOT_FOUND', `Version ${version} does not exist. The latest version is ${latest}.`);
  }

  // Delta 4.1+ and Databricks Runtime 18+ refuse this even if VACUUM never ran. The
  // latest version always works.
  // https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/SnapshotManagement.scala
  // https://learn.microsoft.com/en-us/azure/databricks/tables/history
  const { blockTimeTravelPastRetention, deletedFileRetentionMs } = state.settings;
  if (
    blockTimeTravelPastRetention &&
    version !== latest &&
    commitTime(commit) < action.at - deletedFileRetentionMs
  ) {
    return fail(
      state,
      'BEYOND_RETENTION',
      `Version ${version} is older than the ${deletedFileRetentionMs / DAY_MS}-day retention period, so this engine will not read it.`,
    );
  }

  const activeFiles = replay(state.log, version);
  const { filter } = action;
  const scanned = filter === undefined ? activeFiles : activeFiles.filter((file) => !canSkip(file, filter));
  const skipped = filter === undefined ? [] : activeFiles.filter((file) => canSkip(file, filter));

  // Time travel needs the data files as well as the log.
  // https://docs.delta.io/delta-batch/#data-retention
  const onDisk = new Set(state.disk.map((file) => file.path));
  const missing = scanned.filter(
    (file) =>
      !onDisk.has(file.path) ||
      (file.deletionVector !== undefined &&
        // 'i' means the vector is stored in the log itself, so there is no file.
        file.deletionVector.storageType !== 'i' &&
        !onDisk.has(deletionVectorPath(file.deletionVector))),
  );
  if (missing.length > 0) {
    return fail(
      state,
      'FILES_MISSING',
      `Version ${version} needs ${scanned.length} ${scanned.length === 1 ? 'file' : 'files'}, but ${missing.length} ${missing.length === 1 ? 'is' : 'are'} gone. VACUUM deleted what this version needs.`,
    );
  }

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
        rows: sum(activeFiles, visibleRows),
        checkpointVersion,
        commitsReplayed,
        cost: queryCost({
          usesCheckpoint,
          commitsReplayed,
          filesScanned: scanned.length,
          bytesRead,
          filesWithDeletionVector: scanned.filter((file) => file.deletionVector).length,
        }),
      },
    ],
  };
}

/**
 * VACUUM deletes data files only. Simplification: it writes nothing to the log here. On
 * most storage types except S3, open-source Delta adds two commits without files,
 * VACUUM START and VACUUM END.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/commands/VacuumCommand.scala
 */
function vacuum(state: TableState, action: ActionOf<'vacuum'>): ApplyResult {
  const files = filesToVacuum(state, action.at);
  const paths = files.map((file) => file.path);
  const event: EngineEvent = {
    type: 'vacuumed',
    dryRun: action.dryRun === true,
    paths,
    bytes: sum(files, (file) => file.size),
  };
  if (event.dryRun || files.length === 0) return { state, events: [event] };
  const gone = new Set(paths);
  return {
    state: {
      ...state,
      disk: state.disk.filter((file) => !gone.has(file.path)),
      vacuumed: [...state.vacuumed, ...files.map((file) => ({ ...file, vacuumedAt: action.at }))],
    },
    events: [event],
  };
}

function written(write: Pick<OpenWrite, 'files'>): EngineEvent[] {
  return write.files.map((file) => ({ type: 'fileWritten', file }));
}

function writeNotFound(state: TableState, id: string): ApplyResult {
  return fail(state, 'WRITE_NOT_FOUND', `No write called "${id}" is running.`);
}

function fail(state: TableState, code: ErrorCode, message: string): ApplyResult {
  return { state, events: [{ type: 'error', code, message }] };
}
