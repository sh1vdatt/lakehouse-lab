import type { Commit, ConflictName, OpenWrite } from './types';

export type Conflict = {
  readonly name: ConflictName;
  readonly winnerVersion: number;
  readonly message: string;
};

/**
 * Checks a write against every commit that got in after it started. The checks and
 * their order follow open-source Delta 4.1.0:
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/ConflictChecker.scala
 * https://docs.delta.io/concurrency-control/
 *
 * Its only isolation level is Serializable, and Fabric documents the same. The sample
 * table has no partitions, so ANY file the winner added makes an UPDATE or DELETE fail,
 * even if the winner was a plain append. tests/reality.test.ts compares every pair with
 * real Delta.
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/DeltaConfig.scala
 * https://learn.microsoft.com/en-us/fabric/data-engineering/delta-lake-concurrency-control
 *
 * Databricks is different. Its default level, WriteSerializable, ignores plain appends,
 * and it can also resolve conflicts per row. Neither is modelled.
 * https://docs.databricks.com/aws/en/optimizations/isolation/isolation-levels
 */
export function findConflict(write: OpenWrite, log: readonly Commit[]): Conflict | null {
  for (const winner of log.filter((commit) => commit.version > write.readVersion)) {
    const conflict = checkAgainst(write, winner);
    if (conflict !== null) return conflict;
  }
  return null;
}

function checkAgainst(write: OpenWrite, winner: Commit): Conflict | null {
  const conflict = (name: ConflictName, message: string): Conflict => ({
    name,
    winnerVersion: winner.version,
    message,
  });

  if (!write.isBlindAppend) {
    // 1. Files the write should have read. OPTIMIZE does not change data, so Delta gives
    // it snapshot isolation and skips this check.
    if (write.changesData && winner.actions.some((action) => 'add' in action)) {
      return conflict(
        'ConcurrentAppendException',
        `Version ${winner.version} added files that this ${write.operation} has not read.`,
      );
    }

    // 2. Files the write did read, which are gone now.
    const read = new Set(write.readPaths);
    if (winner.actions.some((action) => 'remove' in action && read.has(action.remove.path))) {
      return conflict(
        'ConcurrentDeleteReadException',
        `Version ${winner.version} removed a file that this ${write.operation} had read.`,
      );
    }
  }

  // 3. Two runs of the same job.
  const txn = write.actions.find((action) => 'txn' in action)?.txn;
  if (txn && winner.actions.some((action) => 'txn' in action && action.txn.appId === txn.appId)) {
    return conflict(
      'ConcurrentTransactionException',
      `Version ${winner.version} came from another run of the job "${txn.appId}".`,
    );
  }
  return null;
}
