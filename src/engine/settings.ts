import type { TableSettings } from './types';

export const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * Open-source Delta defaults.
 * - Checkpoint every 10 commits, and 1 week before removed files may be deleted:
 *   https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/DeltaConfig.scala
 * - OPTIMIZE compacts files under 1 GB, towards 1 GB:
 *   https://learn.microsoft.com/en-us/fabric/data-engineering/table-compaction
 *   Fabric Runtime 2.0 and Databricks choose the target from the table size instead.
 */
export const DEFAULT_SETTINGS: TableSettings = {
  checkpointInterval: 10,
  optimizeMinFileSize: 1_073_741_824,
  optimizeTargetFileSize: 1_073_741_824,
  deletedFileRetentionMs: 7 * DAY_MS,
  blockTimeTravelPastRetention: false,
  deletionVectors: false,
};

/** The table properties to record in `metaData`, only for values that are not defaults. */
export function tableProperties(settings: TableSettings): Record<string, string> {
  return {
    ...(settings.checkpointInterval === DEFAULT_SETTINGS.checkpointInterval
      ? {}
      : { 'delta.checkpointInterval': String(settings.checkpointInterval) }),
    ...(settings.deletedFileRetentionMs === DEFAULT_SETTINGS.deletedFileRetentionMs
      ? {}
      : {
          'delta.deletedFileRetentionDuration': `interval ${settings.deletedFileRetentionMs / 3_600_000} hours`,
        }),
    ...(settings.deletionVectors ? { 'delta.enableDeletionVectors': 'true' } : {}),
  };
}
