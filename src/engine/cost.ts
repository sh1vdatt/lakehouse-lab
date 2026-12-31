import type { QueryCost } from './types';

/**
 * INVENTED numbers. There is no official formula. They only show the direction and the
 * rough size of each effect, for one worker with no cache that reads whole files.
 */
export const COST = {
  /** Read one checkpoint. */
  CHECKPOINT_READ_MS: 20,
  /** Read one JSON commit. */
  COMMIT_READ_MS: 5,
  /** Open one data file and read its footer. */
  FILE_OPEN_MS: 50,
  /** Read or write speed: about 100 MB per second. */
  BYTES_PER_MS: 100_000,
  /** Apply one deletion vector. */
  DV_APPLY_MS: 10,
} as const;

export function queryCost(input: {
  usesCheckpoint: boolean;
  commitsReplayed: number;
  filesScanned: number;
  bytesRead: number;
  filesWithDeletionVector: number;
}): QueryCost {
  const logMs =
    (input.usesCheckpoint ? COST.CHECKPOINT_READ_MS : 0) +
    input.commitsReplayed * COST.COMMIT_READ_MS;
  const openMs = input.filesScanned * COST.FILE_OPEN_MS;
  const readMs = input.bytesRead / COST.BYTES_PER_MS;
  const deletionVectorMs = input.filesWithDeletionVector * COST.DV_APPLY_MS;
  return { logMs, openMs, readMs, deletionVectorMs, totalMs: logMs + openMs + readMs + deletionVectorMs };
}

/** A rewrite reads its input files like a query does, then writes the new bytes. */
export function rewriteCostMs(readCost: QueryCost, bytesWritten: number): number {
  return readCost.totalMs + bytesWritten / COST.BYTES_PER_MS;
}
