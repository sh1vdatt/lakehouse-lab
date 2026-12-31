import type { Commit, ConflictName, OpenWrite } from './types';

export type Conflict = {
  readonly name: ConflictName;
  readonly winnerVersion: number;
  readonly message: string;
};

/**
 * Checks a write against every commit that got in after it started. The checks and
 * their order follow open-source Delta 4.1.0 with its default isolation level,
 * WriteSerializable:
 * https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/ConflictChecker.scala
 * https://docs.delta.io/concurrency-control/
 *
 * The sample table has no partitions. For such a table Delta does not look at which rows
 * or files the winner touched: ANY file added by a commit that was not a blind append
 * makes an UPDATE or DELETE fail. The docs describe this more loosely, as "the same set
 * of files". Databricks can also resolve conflicts per row, which is not modelled.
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
    const winnerIsBlind = winner.actions.some(
      (action) => 'commitInfo' in action && action.commitInfo.isBlindAppend === true,
    );
    const winnerAdds = winner.actions.some((action) => 'add' in action);
    if (write.changesData && winnerAdds && !winnerIsBlind) {
      return conflict(
        'ConcurrentAppendException',
        `Version ${winner.version} added rewritten files that this ${write.operation} should have read.`,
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
  const { txn } = write;
  if (txn && winner.actions.some((action) => 'txn' in action && action.txn.appId === txn.appId)) {
    return conflict(
      'ConcurrentTransactionException',
      `Version ${winner.version} came from another run of the job "${txn.appId}".`,
    );
  }
  return null;
}
