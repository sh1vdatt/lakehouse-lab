import { commitTime, replay, statsOf } from './log';
import type { AddFile, Commit, FileStats, TableState } from './types';

// Read-only facts about a table, for every view to display.

/**
 * - active: the latest version uses the file.
 * - removed: the log mentions the file, but the latest version does not use it. It
 *   stays in storage until VACUUM.
 *   https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
 * - orphan: the log never mentions the file, for example after a crash before the commit.
 */
export type FileState = 'active' | 'removed' | 'orphan';

export type FileFact = {
  readonly path: string;
  readonly size: number;
  readonly state: FileState;
  /** From the log. Missing for orphans and for files added without stats. */
  readonly stats?: FileStats;
};

export type CommitFact = {
  readonly version: number;
  readonly fileName: string;
  readonly timestamp: number;
  /** Missing when the commit has no `commitInfo`, which the protocol allows. */
  readonly operation?: string;
  readonly addedPaths: readonly string[];
  readonly hasCheckpoint: boolean;
};

export type TableFacts = {
  /** In the order they were written. */
  readonly files: readonly FileFact[];
  /** Oldest first. */
  readonly commits: readonly CommitFact[];
};

export function tableFacts(state: TableState): TableFacts {
  return { files: listFiles(state), commits: state.log.map((commit) => describeCommit(commit, state.checkpoints)) };
}

function listFiles(state: TableState): FileFact[] {
  const active = new Set(replay(state.log, state.log.at(-1)?.version ?? -1).map((file) => file.path));
  const mentioned = new Set<string>();
  const adds = new Map<string, AddFile>();
  for (const { actions } of state.log) {
    for (const action of actions) {
      if ('add' in action) {
        mentioned.add(action.add.path);
        adds.set(action.add.path, action.add);
      } else if ('remove' in action) {
        mentioned.add(action.remove.path);
      }
    }
  }

  return state.disk.map(({ path, size }) => {
    const add = adds.get(path);
    const stats = add === undefined ? null : statsOf(add);
    return {
      path,
      size,
      state: active.has(path) ? 'active' : mentioned.has(path) ? 'removed' : 'orphan',
      ...(stats === null ? {} : { stats }),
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

function describeCommit(commit: Commit, checkpoints: readonly number[]): CommitFact {
  const { version, fileName, actions } = commit;
  const info = actions.find((action) => 'commitInfo' in action)?.commitInfo;
  return {
    version,
    fileName,
    timestamp: commitTime(commit),
    ...(info === undefined ? {} : { operation: info.operation }),
    addedPaths: actions.flatMap((action) => ('add' in action ? [action.add.path] : [])),
    hasCheckpoint: checkpoints.includes(version),
  };
}
