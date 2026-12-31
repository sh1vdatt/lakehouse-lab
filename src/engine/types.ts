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
};

/** https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file */
export type RemoveFile = {
  readonly path: string;
  readonly dataChange: boolean;
  readonly deletionTimestamp?: number;
};

/**
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#per-file-statistics
 * `numRecords` covers the whole file. The other three hold one value per column.
 */
export type FileStats = {
  readonly numRecords: number;
  readonly minValues: Readonly<Record<string, string | number>>;
  readonly maxValues: Readonly<Record<string, string | number>>;
  readonly nullCount: Readonly<Record<string, number>>;
};

/** https://github.com/delta-io/delta/blob/master/PROTOCOL.md#protocol-evolution */
export type Protocol = {
  readonly minReaderVersion: number;
  readonly minWriterVersion: number;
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
 * valid JSON here. These are the three fields this simulation writes.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#commit-provenance-information
 */
export type CommitInfo = {
  readonly timestamp: number;
  readonly operation: string;
  /** Lists and maps are stored as JSON text, such as "[]". */
  readonly operationParameters: Readonly<Record<string, string | null>>;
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
};

export type TableState = {
  /** Starts as the seed and moves on with every random draw. */
  readonly randomState: number;
  readonly disk: readonly DataFile[];
  /** Empty means the table has not been created yet. */
  readonly log: readonly Commit[];
};

/** `at` is the time of the action, in milliseconds since the Unix epoch. */
export type Action =
  | { readonly type: 'createTable'; readonly at: number; readonly name: string }
  | {
      readonly type: 'append';
      readonly at: number;
      readonly fileCount: number;
      readonly rowsPerFile: number;
    }
  | { readonly type: 'read'; readonly at: number; readonly version?: number };

export type ErrorCode =
  | 'TABLE_EXISTS'
  | 'TABLE_NOT_FOUND'
  | 'VERSION_NOT_FOUND'
  | 'INVALID_APPEND';

export type EngineEvent =
  | { readonly type: 'fileWritten'; readonly file: DataFile }
  | { readonly type: 'committed'; readonly version: number; readonly fileName: string }
  | {
      readonly type: 'readCompleted';
      readonly version: number;
      readonly activeFiles: readonly AddFile[];
      readonly filesScanned: number;
      readonly bytesRead: number;
    }
  | { readonly type: 'error'; readonly code: ErrorCode; readonly message: string };

export type ApplyResult = {
  readonly state: TableState;
  readonly events: readonly EngineEvent[];
};
