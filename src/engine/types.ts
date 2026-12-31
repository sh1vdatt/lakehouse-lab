// Shapes used by the engine. The log types mirror the JSON that Delta writes,
// limited to the fields this simulation uses.

/**
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
 * Every field is required by the protocol except `stats`.
 */
export type AddFile = {
  readonly path: string;
  readonly partitionValues: Readonly<Record<string, string>>;
  readonly size: number;
  readonly modificationTime: number;
  readonly dataChange: boolean;
  /** A JSON string, not an object. Parses to `FileStats`. */
  readonly stats?: string;
  readonly deletionVector?: DeletionVector;
};

/**
 * Marks rows of a data file as deleted without rewriting the file. Together with the
 * path it identifies a logical file.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#deletion-vector-descriptor-schema
 */
export type DeletionVector = {
  /** 'u' means a file in the table folder, named after a UUID. */
  readonly storageType: 'u' | 'i' | 'p';
  /** The protocol packs the UUID as base85 text. The simulation writes it in plain form. */
  readonly pathOrInlineDv: string;
  readonly offset?: number;
  readonly sizeInBytes: number;
  /** How many rows it marks as deleted. */
  readonly cardinality: number;
};

/** https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file */
export type RemoveFile = {
  readonly path: string;
  readonly dataChange: boolean;
  readonly deletionTimestamp?: number;
  readonly deletionVector?: DeletionVector;
};

/**
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#per-file-statistics
 * `numRecords` covers the whole file. The other three hold one value per column.
 */
export type FileStats = {
  /** Physical rows in the file, including rows that a deletion vector marks as deleted. */
  readonly numRecords: number;
  readonly minValues: Readonly<Record<string, string | number>>;
  readonly maxValues: Readonly<Record<string, string | number>>;
  readonly nullCount: Readonly<Record<string, number>>;
};

/** https://github.com/delta-io/delta/blob/master/PROTOCOL.md#protocol-evolution */
export type Protocol = {
  readonly minReaderVersion: number;
  readonly minWriterVersion: number;
  readonly readerFeatures?: readonly string[];
  readonly writerFeatures?: readonly string[];
};

/** https://github.com/delta-io/delta/blob/master/PROTOCOL.md#change-metadata */
export type Metadata = {
  readonly id: string;
  readonly name?: string;
  readonly format: {
    readonly provider: 'parquet';
    readonly options: Readonly<Record<string, string>>;
  };
  readonly schemaString: string;
  readonly partitionColumns: readonly string[];
  readonly configuration: Readonly<Record<string, string>>;
  readonly createdTime?: number;
};

/**
 * Who did what, for people reading the history. The protocol lets a writer store any
 * valid JSON here. These are the fields this simulation writes.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#commit-provenance-information
 */
export type CommitInfo = {
  readonly timestamp: number;
  readonly operation: string;
  /** Lists and maps are stored as JSON text, such as "[]". */
  readonly operationParameters: Readonly<Record<string, string | boolean | null>>;
  /** True when the write only added files and read nothing. */
  readonly isBlindAppend?: boolean;
};

export type LogAction =
  | { readonly commitInfo: CommitInfo }
  | { readonly protocol: Protocol }
  | { readonly metaData: Metadata }
  | { readonly add: AddFile }
  | { readonly remove: RemoveFile };

export type Commit = {
  readonly version: number;
  readonly fileName: string;
  readonly actions: readonly LogAction[];
};

/**
 * A Parquet file in storage. It has no "active" flag on purpose: storage does not
 * know which files the table uses. Only the log does.
 */
export type DataFile = {
  readonly path: string;
  readonly size: number;
  readonly createdAt: number;
  /** Missing for ordinary data files. */
  readonly kind?: 'deletionVector';
};

export type VacuumedFile = DataFile & { readonly vacuumedAt: number };

/** A range on one column, both ends included. */
export type Filter = {
  readonly column: string;
  readonly min: number | string;
  readonly max: number | string;
};

export type TableSettings = {
  /** `delta.checkpointInterval` */
  readonly checkpointInterval: number;
  /** OPTIMIZE rewrites files smaller than this. */
  readonly optimizeMinFileSize: number;
  /** OPTIMIZE aims for files of this size. */
  readonly optimizeTargetFileSize: number;
  /** `delta.deletedFileRetentionDuration` */
  readonly deletedFileRetentionMs: number;
  /** Newer engines refuse old versions even when the files still exist. */
  readonly blockTimeTravelPastRetention: boolean;
};

/** A write that has put its files in storage but has not committed yet. */
export type OpenWrite = {
  readonly id: string;
  readonly operation: string;
  /** The latest version when the write began. */
  readonly readVersion: number;
  readonly files: readonly DataFile[];
  readonly actions: readonly LogAction[];
};

export type TableState = {
  /** Starts as the seed and moves on with every random draw. */
  readonly randomState: number;
  readonly settings: TableSettings;
  readonly disk: readonly DataFile[];
  /** Files that VACUUM deleted, so the UI can show what is gone. */
  readonly vacuumed: readonly VacuumedFile[];
  /** Empty means the table has not been created yet. */
  readonly log: readonly Commit[];
  /** Versions that have a checkpoint, oldest first. */
  readonly checkpoints: readonly number[];
  readonly openWrites: readonly OpenWrite[];
  /** The next `order_id` an append will use. */
  readonly nextOrderId: number;
};

export type AppendInput = {
  readonly fileCount: number;
  readonly rowsPerFile: number;
  /** Fixes the simulated row size. Without it, each file draws a random one. */
  readonly bytesPerRow?: number;
  /** Gives every file the full value range of `amount` and `customer_id`. */
  readonly fullRange?: boolean;
};

export type WriteInput =
  | ({ readonly kind: 'append' } & AppendInput)
  | { readonly kind: 'optimize' };

type Timed = {
  /** The time of the action, in milliseconds since the Unix epoch. */
  readonly at: number;
};

export type Action =
  | ({ readonly type: 'createTable'; readonly name: string } & Timed)
  | ({ readonly type: 'append' } & AppendInput & Timed)
  | ({ readonly type: 'optimize' } & Timed)
  | ({ readonly type: 'read'; readonly version?: number; readonly filter?: Filter } & Timed)
  | ({ readonly type: 'vacuum'; readonly dryRun?: boolean } & Timed)
  /**
   * Puts the files in storage, but does not commit. Appends only: they read nothing, so
   * no other commit can get in their way. Other writes would need a conflict check.
   * https://docs.delta.io/concurrency-control/
   */
  | ({ readonly type: 'beginWrite'; readonly id: string; readonly write: Extract<WriteInput, { kind: 'append' }> } & Timed)
  | ({ readonly type: 'commitWrite'; readonly id: string } & Timed);

export type ErrorCode =
  | 'TABLE_EXISTS'
  | 'TABLE_NOT_FOUND'
  | 'VERSION_NOT_FOUND'
  | 'INVALID_APPEND'
  | 'FILES_MISSING'
  | 'BEYOND_RETENTION'
  | 'WRITE_EXISTS'
  | 'WRITE_NOT_FOUND';

/** Simulated milliseconds. */
export type QueryCost = {
  readonly logMs: number;
  readonly openMs: number;
  readonly readMs: number;
  readonly deletionVectorMs: number;
  readonly totalMs: number;
};

export type ReadCompleted = {
  readonly type: 'readCompleted';
  readonly version: number;
  readonly activeFiles: readonly AddFile[];
  readonly scannedPaths: readonly string[];
  readonly skippedPaths: readonly string[];
  readonly filesScanned: number;
  readonly filesSkipped: number;
  readonly bytesRead: number;
  /** Rows in this table version, after deletion vectors. The filter does not change it. */
  readonly rows: number;
  /** The checkpoint the reader started from, or null. */
  readonly checkpointVersion: number | null;
  readonly commitsReplayed: number;
  readonly cost: QueryCost;
};

export type EngineEvent =
  | { readonly type: 'fileWritten'; readonly file: DataFile }
  | {
      readonly type: 'committed';
      readonly version: number;
      readonly fileName: string;
      readonly operation: string;
      readonly addedPaths: readonly string[];
      readonly removedPaths: readonly string[];
    }
  | { readonly type: 'checkpointWritten'; readonly version: number }
  | ReadCompleted
  | {
      readonly type: 'optimized';
      readonly filesRemoved: number;
      readonly filesAdded: number;
      readonly bytesWritten: number;
      /** Simulated: read the old files, then write the new ones. */
      readonly costMs: number;
    }
  | { readonly type: 'nothingToOptimize' }
  | {
      readonly type: 'vacuumed';
      readonly dryRun: boolean;
      readonly paths: readonly string[];
      readonly bytes: number;
    }
  | { readonly type: 'writeStarted'; readonly id: string; readonly readVersion: number }
  | { readonly type: 'error'; readonly code: ErrorCode; readonly message: string };

export type ApplyResult = {
  readonly state: TableState;
  readonly events: readonly EngineEvent[];
};
