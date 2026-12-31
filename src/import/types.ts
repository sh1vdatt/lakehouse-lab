export type ImportPlatform = 'oss' | 'fabric' | 'databricks' | 'unknown';

/** Where log files come from. A new platform is a new source, not new Delta rules. */
export interface LogSource {
  readonly platform: ImportPlatform;
  list(): Promise<readonly { name: string; size: number }[]>;
  read(name: string): Promise<ArrayBuffer>;
}

/** A problem the user can act on. Messages never quote values, paths or names from the log. */
export class ImportError extends Error {}
