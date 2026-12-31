import type { CommitInfo } from './types';

// `commitInfo` is free-form in the protocol, so these names and keys follow what
// open-source Delta 4.1.0 (Spark) writes. Fabric and Databricks may write other values.
// https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/DeltaOperations.scala
//
// The engine puts `commitInfo` first in each commit. The protocol requires that only
// when In-Commit Timestamps are enabled, and allows it otherwise.
// https://github.com/delta-io/delta/blob/master/PROTOCOL.md#commit-provenance-information

/**
 * `isManaged` is text, and `clusterBy` is "[]" when there is no clustering.
 * [VERIFY] How an empty `description` is written. Not confirmed against a real log.
 */
export function createTableInfo(at: number, properties: Readonly<Record<string, string>>): CommitInfo {
  return {
    timestamp: at,
    operation: 'CREATE TABLE',
    operationParameters: {
      isManaged: 'true',
      description: null,
      partitionBy: '[]',
      clusterBy: '[]',
      properties: JSON.stringify(properties),
    },
  };
}

/**
 * The name `WRITE` is also in the docs: https://docs.delta.io/delta-utility/
 * The parameters match the protocol's own `commitInfo` example.
 */
export function appendInfo(at: number): CommitInfo {
  return {
    timestamp: at,
    operation: 'WRITE',
    operationParameters: { mode: 'Append', partitionBy: '[]' },
    isBlindAppend: true,
  };
}

export function optimizeInfo(at: number, zOrderBy: readonly string[]): CommitInfo {
  return {
    timestamp: at,
    operation: 'OPTIMIZE',
    operationParameters: {
      predicate: '[]',
      zOrderBy: JSON.stringify(zOrderBy),
      clusterBy: '[]',
      auto: false,
    },
    isBlindAppend: false,
  };
}

export function reorgInfo(at: number): CommitInfo {
  return {
    timestamp: at,
    operation: 'REORG',
    operationParameters: { predicate: '[]', applyPurge: true },
    isBlindAppend: false,
  };
}

/** The key is `predicate`. Spark's exact text for the expression is not reproduced. */
export function changeInfo(at: number, operation: 'DELETE' | 'UPDATE', predicate: string): CommitInfo {
  return {
    timestamp: at,
    operation,
    operationParameters: { predicate: JSON.stringify([predicate]) },
    isBlindAppend: false,
  };
}
