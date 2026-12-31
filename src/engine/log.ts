import type { AddFile, Commit, DeletionVector, FileStats, RemoveFile } from './types';

/**
 * Commit files are named with the version, zero-padded to 20 digits.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries
 */
export function commitFileName(version: number): string {
  return `${String(version).padStart(20, '0')}.json`;
}

/**
 * The text of a commit file: newline-delimited JSON, one action per line.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries
 */
export function commitToText(commit: Commit): string {
  return commit.actions.map((action) => JSON.stringify(action)).join('\n');
}

/**
 * Works out which files are active at a version by replaying the log up to it.
 *
 * Commits are applied in ascending version order. The newest add or remove for each
 * file wins, and reads use only the adds that are left.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#action-reconciliation
 *
 * A file is identified by path plus deletion vector id, so one commit may remove a file
 * with its old vector and add the same path with a new one, in any order.
 *
 * Only `add` and `remove` matter here. `commitInfo` describes the commit and never
 * changes which files are active.
 *
 * Order inside one commit does not matter: a commit must not hold two actions that
 * reconcile with each other, such as an add and a remove of the same logical file.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries-1
 */
export function replay(log: readonly Commit[], version: number): AddFile[] {
  const active = new Map<string, AddFile>();
  const commits = log
    .filter((commit) => commit.version <= version)
    .sort((a, b) => a.version - b.version);

  for (const commit of commits) {
    for (const action of commit.actions) {
      if ('add' in action) active.set(logicalFileKey(action.add), action.add);
      else if ('remove' in action) active.delete(logicalFileKey(action.remove));
    }
  }
  return [...active.values()];
}

/**
 * The unique id is storage type plus path, then `@offset` when there is an offset.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#derived-fields
 */
export function deletionVectorId(vector: DeletionVector): string {
  const id = `${vector.storageType}${vector.pathOrInlineDv}`;
  return vector.offset === undefined ? id : `${id}@${vector.offset}`;
}

function logicalFileKey(file: AddFile | RemoveFile): string {
  // `?? null` also covers logs that write `"deletionVector": null`.
  const vector = file.deletionVector ?? null;
  return vector === null ? file.path : `${file.path}\n${deletionVectorId(vector)}`;
}

/** Where the simulation stores a deletion vector file, relative to the table folder. */
export function deletionVectorPath({ pathOrInlineDv }: Pick<DeletionVector, 'pathOrInlineDv'>): string {
  return `deletion_vector_${pathOrInlineDv}.bin`;
}

const parsedStats = new WeakMap<AddFile, FileStats | null>();

/** Stats are JSON text in the log. Returns null when there are none, or they are broken. */
export function statsOf(file: AddFile): FileStats | null {
  const known = parsedStats.get(file);
  if (known !== undefined) return known;
  const stats = parseStats(file.stats);
  parsedStats.set(file, stats);
  return stats;
}

function parseStats(text: string | undefined): FileStats | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as Partial<FileStats> | null;
    if (raw === null || typeof raw.numRecords !== 'number') return null;
    return {
      numRecords: raw.numRecords,
      minValues: raw.minValues ?? {},
      maxValues: raw.maxValues ?? {},
      nullCount: raw.nullCount ?? {},
      ...(raw.tightBounds === undefined ? {} : { tightBounds: raw.tightBounds }),
    };
  } catch {
    return null;
  }
}

/** Rows a reader sees in a file: physical rows minus the ones its vector marks. */
export function visibleRows(file: AddFile): number {
  return (statsOf(file)?.numRecords ?? 0) - (file.deletionVector?.cardinality ?? 0);
}

/** When a commit happened, from its `commitInfo`. 0 when it has none. */
export function commitTime(commit: Commit): number {
  const info = commit.actions.find((action) => 'commitInfo' in action)?.commitInfo;
  return info?.timestamp ?? 0;
}
