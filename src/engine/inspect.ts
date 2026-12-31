import { replay } from './log';
import type { AddFile, Commit, FileStats, TableState } from './types';

// Read-only facts about a table, for the UI to display.

/**
 * - active: the latest version uses the file.
 * - removed: the log mentions the file, but the latest version does not use it. It
 *   stays in storage until VACUUM.
 *   https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
 * - orphan: the log never mentions the file, for example after a crash before the commit.
 */
export type FileState = 'active' | 'removed' | 'orphan';

export type StoredFile = {
  readonly path: string;
  readonly size: number;
  readonly state: FileState;
  /** From the log. Missing for orphans and for files added without stats. */
  readonly stats?: FileStats;
};

export type CommitSummary = {
  readonly version: number;
  readonly fileName: string;
  /** Missing when the commit has no `commitInfo`, which the protocol allows. */
  readonly operation?: string;
  readonly addedPaths: readonly string[];
};

/** Every file in storage, in the order it was written. */
export function listStoredFiles(state: TableState): StoredFile[] {
  const latestVersion = state.log.at(-1)?.version ?? -1;
  const active = new Set(replay(state.log, latestVersion).map((file) => file.path));
  const mentioned = new Set<string>();
  const adds = new Map<string, AddFile>();
  for (const commit of state.log) {
    for (const action of commit.actions) {
      if ('add' in action) {
        mentioned.add(action.add.path);
        adds.set(action.add.path, action.add);
      } else if ('remove' in action) {
        mentioned.add(action.remove.path);
      }
    }
  }

  return state.disk.map(({ path, size }) => {
    const stats = adds.get(path)?.stats;
    return {
      path,
      size,
      state: active.has(path) ? 'active' : mentioned.has(path) ? 'removed' : 'orphan',
      ...(stats === undefined ? {} : { stats: JSON.parse(stats) as FileStats }),
    };
  });
}

/** Counts every file in storage, whether or not the table still uses it. */
export function storageTotals(state: TableState): { files: number; bytes: number } {
  return {
    files: state.disk.length,
    bytes: state.disk.reduce((total, file) => total + file.size, 0),
  };
}

export function listCommitsNewestFirst(state: TableState): CommitSummary[] {
  return state.log.toSorted((a, b) => b.version - a.version).map(summarise);
}

function summarise({ version, fileName, actions }: Commit): CommitSummary {
  const info = actions.find((action) => 'commitInfo' in action)?.commitInfo;
  return {
    version,
    fileName,
    ...(info === undefined ? {} : { operation: info.operation }),
    addedPaths: actions.flatMap((action) => ('add' in action ? [action.add.path] : [])),
  };
}
