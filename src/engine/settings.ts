import type { TableSettings } from './types';

/**
 * The open-source Delta default: a checkpoint every 10 commits.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/DeltaConfig.scala
 */
export const DEFAULT_SETTINGS: TableSettings = {
  checkpointInterval: 10,
};

/** The table properties to record in `metaData`, only for values that are not defaults. */
export function tableProperties(settings: TableSettings): Record<string, string> {
  return settings.checkpointInterval === DEFAULT_SETTINGS.checkpointInterval
    ? {}
    : { 'delta.checkpointInterval': String(settings.checkpointInterval) };
}
