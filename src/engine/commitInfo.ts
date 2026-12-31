import type { CommitInfo } from './types';

// `commitInfo` is free-form in the protocol, so these names and keys follow what
// open-source Delta (Spark) writes. Fabric and Databricks may write other values.
// Names and keys:
// https://github.com/delta-io/delta/blob/master/spark/src/main/scala/org/apache/spark/sql/delta/DeltaOperations.scala
//
// The engine puts `commitInfo` first in each commit. The protocol requires that only
// when In-Commit Timestamps are enabled, and allows it otherwise.
// https://github.com/delta-io/delta/blob/master/PROTOCOL.md#commit-provenance-information

/**
 * [VERIFY] The operation name and the four keys are confirmed in DeltaOperations.scala.
 * Not confirmed against a real log: the exact values of `isManaged` and an empty
 * `description`. The source also writes a clustering parameter, left out here because
 * its key was not confirmed.
 */
export function createTableInfo(at: number): CommitInfo {
  return {
    timestamp: at,
    operation: 'CREATE TABLE',
    operationParameters: {
      isManaged: 'true',
      description: null,
      partitionBy: '[]',
      properties: '{}',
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
  };
}
