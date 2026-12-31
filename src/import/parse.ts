import { commitFileName, commitTime, deletionVectorPath } from '../engine/log';
import { DAY_MS, DEFAULT_SETTINGS } from '../engine/settings';
import { createInitialState } from '../engine/apply';
import type { AddFile, Commit, DataFile, DeletionVector, LogAction, RemoveFile, TableState } from '../engine/types';
import { ImportError } from './types';

// Pure: log file contents in, engine state out. The engine's own replay then works out
// the versions, so there is one set of Delta rules.
//
// Privacy: user names, predicates and table names are dropped here and never stored.

export const LIMITS = { files: 5_000, bytes: 200_000_000 } as const;

/**
 * Reader features whose effect on the log we know. They change how data files are read,
 * not which files belong to a version, so listing files is still right.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#valid-feature-names-in-table-features
 */
const KNOWN_READER_FEATURES: ReadonlySet<string> = new Set([
  'columnMapping',
  'deletionVectors',
  'timestampNtz',
  'typeWidening',
  'v2Checkpoint',
  'vacuumProtocolCheck',
  'variantType',
  'variantShredding',
]);

export type ImportPlan = {
  /** Read before the commits, when the oldest commits are gone. */
  readonly checkpoint: { readonly name: string; readonly version: number } | null;
  readonly commits: readonly { readonly name: string; readonly version: number }[];
  /** Every checkpoint in the folder, for the cost of a query. */
  readonly checkpoints: readonly number[];
};

/**
 * Chooses which files to read.
 *
 * The log must be complete from version 0 or from a checkpoint. Old commits are deleted
 * after a while, so a log that starts at a checkpoint is normal. We take the OLDEST
 * usable checkpoint, to keep as much history as possible.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#checkpoints
 *
 * Checksums, compacted files and `_last_checkpoint` are optional for readers.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#log-compaction-files
 */
export function planImport(files: readonly { name: string; size: number }[]): ImportPlan {
  const commits = new Map<number, string>();
  const classic = new Map<number, string>();
  const otherCheckpoints = new Set<number>();
  for (const { name } of files) {
    const commit = /^(\d{20})\.json$/.exec(name);
    const checkpoint = /^(\d{20})\.checkpoint\.(.+)$/.exec(name);
    if (commit) commits.set(Number(commit[1]), name);
    else if (checkpoint?.[2] === 'parquet') classic.set(Number(checkpoint[1]), name);
    else if (checkpoint) otherCheckpoints.add(Number(checkpoint[1]));
  }
  if (commits.size === 0 && classic.size === 0) {
    throw new ImportError('No Delta log files here. Choose the _delta_log folder inside the table folder.');
  }

  const latest = Math.max(...commits.keys(), ...classic.keys());
  // Walk back from the newest version to the first gap.
  let start = latest + 1;
  while (commits.has(start - 1)) start--;

  const checkpoints = [...new Set([...classic.keys(), ...otherCheckpoints])].sort((a, b) => a - b);
  const listCommits = (from: number) =>
    [...commits]
      .filter(([version]) => version >= from)
      .map(([version, name]) => ({ version, name }))
      .sort((a, b) => a.version - b.version);

  if (start === 0) return { checkpoint: null, commits: listCommits(0), checkpoints };

  const base = [...classic.keys()].filter((version) => version >= start - 1).sort((a, b) => a - b)[0];
  const checkpointName = base === undefined ? undefined : classic.get(base);
  if (base !== undefined && checkpointName !== undefined) {
    return {
      checkpoint: { name: checkpointName, version: base },
      commits: listCommits(base + 1),
      checkpoints: checkpoints.filter((version) => version >= base),
    };
  }
  if ([...otherCheckpoints].some((version) => version >= start - 1)) {
    throw new ImportError(
      'The oldest commits are gone, and this table uses a checkpoint type that is not supported yet (V2, UUID-named or multi-part).',
    );
  }
  throw new ImportError(
    `Version ${start - 1} is missing (${commitFileName(start - 1)}), and there is no checkpoint to start from. Export the whole folder and try again.`,
  );
}

type Raw = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
/** Parquet gives whole numbers as BigInt. */
const number = (value: unknown) =>
  typeof value === 'number' ? value : typeof value === 'bigint' ? Number(value) : undefined;

export function parseCommit(version: number, content: string): Commit {
  const actions: LogAction[] = [];
  content.split('\n').forEach((line, index) => {
    if (line.trim() === '') return;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      throw new ImportError(`Version ${version}, line ${index + 1} is not valid JSON.`);
    }
    if (isObject(raw)) actions.push(...parseAction(raw, `Version ${version}`));
  });
  return { version, fileName: commitFileName(version), actions };
}

/** A checkpoint is the whole table state, so it can stand in for all earlier commits. */
export function parseCheckpoint(version: number, rows: readonly unknown[]): Commit {
  const actions = rows.flatMap((row) => (isObject(row) ? parseAction(row, `The checkpoint of version ${version}`) : []));
  if (rows.some((row) => isObject(row) && isObject(row['sidecar']))) {
    throw new ImportError('This table keeps its checkpoint in separate sidecar files, which is not supported yet.');
  }
  if (!actions.some((action) => 'protocol' in action)) {
    throw new ImportError(`The checkpoint of version ${version} has no protocol. The file may be incomplete.`);
  }
  return { version, fileName: commitFileName(version), actions };
}

/**
 * Keeps what the engine needs. Unknown actions and fields are ignored, as the protocol asks.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#protocol-evolution
 */
function parseAction(raw: Raw, where: string): LogAction[] {
  const { add, remove, protocol, metaData, commitInfo } = raw;
  if (isObject(protocol)) return [checkProtocol(protocol, where)];
  if (isObject(add)) return [{ add: parseAdd(add, where) }];
  if (isObject(remove)) return [{ remove: parseRemove(remove, where) }];
  if (isObject(metaData)) {
    const configuration = isObject(metaData['configuration']) ? metaData['configuration'] : {};
    const retention = text(configuration['delta.deletedFileRetentionDuration']);
    return [
      {
        metaData: {
          id: '',
          format: { provider: 'parquet', options: {} },
          schemaString: '',
          partitionColumns: [],
          configuration: retention === undefined ? {} : { 'delta.deletedFileRetentionDuration': retention },
        },
      },
    ];
  }
  if (isObject(commitInfo)) {
    return [
      {
        commitInfo: {
          timestamp: number(commitInfo['inCommitTimestamp']) ?? number(commitInfo['timestamp']) ?? 0,
          operation: text(commitInfo['operation']) ?? 'Operation not recorded',
          operationParameters: {},
        },
      },
    ];
  }
  return [];
}

function checkProtocol(raw: Raw, where: string): LogAction {
  const minReaderVersion = number(raw['minReaderVersion']) ?? 0;
  const minWriterVersion = number(raw['minWriterVersion']) ?? 0;
  const features = Array.isArray(raw['readerFeatures']) ? raw['readerFeatures'].map(String) : [];
  // The newest commits may be known only to the catalog, so the folder can be out of date.
  // https://github.com/delta-io/delta/blob/master/PROTOCOL.md#catalog-managed-tables
  if (features.some((feature) => /^catalog(Managed|Owned)/.test(feature))) {
    throw new ImportError(
      'This table is managed by a catalog. Its newest commits may be known only to the catalog, so reading it from files is not supported.',
    );
  }
  const unknown = features.filter((feature) => !KNOWN_READER_FEATURES.has(feature));
  if (minReaderVersion > 3 || unknown.length > 0) {
    throw new ImportError(
      `${where} needs a reader feature this app does not know: ${unknown.join(', ') || `reader version ${minReaderVersion}`}.`,
    );
  }
  return { protocol: { minReaderVersion, minWriterVersion, ...(features.length > 0 ? { readerFeatures: features } : {}) } };
}

function parseAdd(raw: Raw, where: string): AddFile {
  const path = text(raw['path']);
  const size = number(raw['size']);
  if (path === undefined || size === undefined) {
    throw new ImportError(`${where} has an "add" action without a path or a size.`);
  }
  const stats = text(raw['stats']);
  return {
    path,
    partitionValues: {},
    size,
    modificationTime: number(raw['modificationTime']) ?? 0,
    dataChange: raw['dataChange'] !== false,
    ...(stats === undefined ? {} : { stats }),
    ...parseVector(raw['deletionVector']),
  };
}

function parseRemove(raw: Raw, where: string): RemoveFile & { size?: number } {
  const path = text(raw['path']);
  if (path === undefined) throw new ImportError(`${where} has a "remove" action without a path.`);
  const deletionTimestamp = number(raw['deletionTimestamp']);
  const size = number(raw['size']);
  return {
    path,
    dataChange: raw['dataChange'] !== false,
    ...(deletionTimestamp === undefined ? {} : { deletionTimestamp }),
    ...(size === undefined ? {} : { size }),
    ...parseVector(raw['deletionVector']),
  };
}

function parseVector(raw: unknown): { deletionVector?: DeletionVector } {
  if (!isObject(raw)) return {};
  const storageType = text(raw['storageType']);
  const pathOrInlineDv = text(raw['pathOrInlineDv']);
  if ((storageType !== 'u' && storageType !== 'i' && storageType !== 'p') || pathOrInlineDv === undefined) return {};
  const offset = number(raw['offset']);
  return {
    deletionVector: {
      storageType,
      pathOrInlineDv,
      ...(offset === undefined ? {} : { offset }),
      sizeInBytes: number(raw['sizeInBytes']) ?? 0,
      cardinality: number(raw['cardinality']) ?? 0,
    },
  };
}

/** Turns the parsed log into engine state. */
export function buildTable(plan: ImportPlan, log: readonly Commit[]): TableState {
  if (!log.some((commit) => commit.actions.some((action) => 'protocol' in action))) {
    throw new ImportError('The log has no protocol action, so it is not a complete Delta log.');
  }
  // We see the log, not the storage folder. So "disk" is every file the log mentions, and
  // the screen says that removed files may still be there.
  const disk = new Map<string, DataFile>();
  let retentionMs = DEFAULT_SETTINGS.deletedFileRetentionMs;
  for (const commit of log) {
    for (const action of commit.actions) {
      if ('metaData' in action) {
        retentionMs =
          parseInterval(action.metaData.configuration['delta.deletedFileRetentionDuration']) ??
          DEFAULT_SETTINGS.deletedFileRetentionMs;
      }
      const file = 'add' in action ? action.add : 'remove' in action ? action.remove : null;
      if (file === null) continue;
      if (!disk.has(file.path)) {
        const size = 'size' in file && typeof file.size === 'number' ? file.size : 0;
        const createdAt = 'modificationTime' in file ? file.modificationTime : 0;
        disk.set(file.path, { path: file.path, size, createdAt });
      }
      const vector = file.deletionVector;
      if (vector && vector.storageType !== 'i') {
        const path = deletionVectorPath(vector);
        const known = disk.get(path);
        // Several vectors can share one file, at different offsets.
        disk.set(path, {
          path,
          size: Math.max(known?.size ?? 0, (vector.offset ?? 0) + vector.sizeInBytes),
          createdAt: known?.createdAt ?? commitTime(commit),
          kind: 'deletionVector',
        });
      }
    }
  }
  return {
    ...createInitialState(0, { deletedFileRetentionMs: retentionMs }),
    disk: [...disk.values()],
    log,
    checkpoints: plan.checkpoints,
  };
}

/** Reads values such as "interval 7 days". Returns undefined for anything else. */
export function parseInterval(value: string | undefined): number | undefined {
  const match = /^\s*(?:interval\s+)?(\d+)\s+(hour|day|week)s?\s*$/i.exec(value ?? '');
  if (!match) return undefined;
  const unit = { hour: DAY_MS / 24, day: DAY_MS, week: 7 * DAY_MS }[match[2]?.toLowerCase() as 'hour' | 'day' | 'week'];
  return Number(match[1]) * unit;
}
