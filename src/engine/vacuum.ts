import { deletionVectorPath, replay } from './log';
import type { DataFile, TableState } from './types';

/**
 * The files VACUUM would delete now. Two different clocks decide:
 * - A removed file: the time in `deletionTimestamp`, not the time it was written.
 * - A file the log never mentions: only the time it was written, because nothing else
 *   is known about it. That includes files of a write that is still running.
 * Both must be strictly older than the retention period.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/commands/VacuumCommand.scala
 * https://docs.delta.io/delta-utility/#remove-files-no-longer-referenced-by-a-delta-table
 */
export function filesToVacuum(state: TableState, now: number): DataFile[] {
  const deleteBefore = now - state.settings.deletedFileRetentionMs;
  const keep = new Set<string>();
  const keepFile = (path: string, vector: Parameters<typeof deletionVectorPath>[0] | undefined) => {
    keep.add(path);
    if (vector) keep.add(deletionVectorPath(vector));
  };

  for (const file of replay(state.log, state.log.at(-1)?.version ?? -1)) {
    keepFile(file.path, file.deletionVector);
  }
  for (const { actions } of state.log) {
    for (const action of actions) {
      if (!('remove' in action)) continue;
      // A tombstone with no time counts as very old, as in VacuumCommand.
      const { path, deletionTimestamp = 0, deletionVector } = action.remove;
      if (deletionTimestamp >= deleteBefore) keepFile(path, deletionVector);
    }
  }
  return state.disk.filter((file) => file.createdAt < deleteBefore && !keep.has(file.path));
}
