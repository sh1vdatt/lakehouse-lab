import { appendInfo, createTableInfo } from './commitInfo';
import { commitFileName, replay } from './log';
import { createRandom } from './random';
import { makeAddFile, nextOrderId, SCHEMA_STRING } from './sampleData';
import type {
  Action,
  AddFile,
  ApplyResult,
  Commit,
  DataFile,
  EngineEvent,
  ErrorCode,
  LogAction,
  TableState,
} from './types';

type ActionOf<T extends Action['type']> = Extract<Action, { type: T }>;

export function createInitialState(seed: number): TableState {
  return { randomState: seed >>> 0, disk: [], log: [] };
}

/** The engine's only entry point. It never changes the state it is given. */
export function apply(state: TableState, action: Action): ApplyResult {
  switch (action.type) {
    case 'createTable':
      return createTable(state, action);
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
  const commit = nextCommit(state.log, [
    { commitInfo: createTableInfo(action.at) },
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
        configuration: {},
        createdTime: action.at,
      },
    },
  ]);
  return {
    state: { ...state, randomState: random.state(), log: [commit] },
    events: [committed(commit)],
  };
}

function append(state: TableState, action: ActionOf<'append'>): ApplyResult {
  const { at, fileCount, rowsPerFile } = action;
  if (state.log.length === 0) return tableNotFound(state);
  if (!isPositiveWhole(fileCount) || !isPositiveWhole(rowsPerFile)) {
    return fail(
      state,
      'INVALID_APPEND',
      `An append needs at least one file and one row per file, in whole numbers. Got ${fileCount} files and ${rowsPerFile} rows per file.`,
    );
  }

  const random = createRandom(state.randomState);
  const firstOrderId = nextOrderId(state.log);
  const adds: AddFile[] = Array.from({ length: fileCount }, (_, index) =>
    makeAddFile(random, {
      index,
      firstOrderId: firstOrderId + index * rowsPerFile,
      rows: rowsPerFile,
      at,
    }),
  );

  // Step 1: the files reach storage. Readers cannot see them yet.
  const files: DataFile[] = adds.map(({ path, size }) => ({ path, size, createdAt: at }));
  // Step 2: a single commit makes all of them visible together, because the commit
  // file is the unit of atomicity.
  // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries
  const commit = nextCommit(state.log, [
    { commitInfo: appendInfo(at) },
    ...adds.map((add) => ({ add })),
  ]);

  return {
    state: {
      randomState: random.state(),
      disk: [...state.disk, ...files],
      log: [...state.log, commit],
    },
    events: [
      ...files.map((file): EngineEvent => ({ type: 'fileWritten', file })),
      committed(commit),
    ],
  };
}

function read(state: TableState, action: ActionOf<'read'>): ApplyResult {
  const latest = state.log.at(-1);
  if (latest === undefined) return tableNotFound(state);

  const version = action.version ?? latest.version;
  if (!state.log.some((commit) => commit.version === version)) {
    return fail(
      state,
      'VERSION_NOT_FOUND',
      `Version ${version} does not exist. The latest version is ${latest.version}.`,
    );
  }

  const activeFiles = replay(state.log, version);
  return {
    state,
    events: [
      {
        type: 'readCompleted',
        version,
        activeFiles,
        // Simplification: every active file is read in full. Real engines can skip
        // files using stats, and can read only the columns and row groups they need.
        filesScanned: activeFiles.length,
        bytesRead: activeFiles.reduce((total, file) => total + file.size, 0),
      },
    ],
  };
}

/** Each commit takes the next version number, starting at 0. */
function nextCommit(log: readonly Commit[], actions: readonly LogAction[]): Commit {
  const version = (log.at(-1)?.version ?? -1) + 1;
  return { version, fileName: commitFileName(version), actions };
}

function committed({ version, fileName }: Commit): EngineEvent {
  return { type: 'committed', version, fileName };
}

function tableNotFound(state: TableState): ApplyResult {
  return fail(state, 'TABLE_NOT_FOUND', 'The table does not exist yet. Create it first.');
}

function fail(state: TableState, code: ErrorCode, message: string): ApplyResult {
  return { state, events: [{ type: 'error', code, message }] };
}

function isPositiveWhole(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}
