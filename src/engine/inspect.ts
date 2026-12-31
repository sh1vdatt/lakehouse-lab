import { commitTime, deletionVectorPath, replay, statsOf } from './log';
import type { AddFile, FileStats, TableState } from './types';

// Read-only facts about a table, for every view to display.

/**
 * How a file relates to the version being viewed:
 * - active: this version uses the file.
 * - removed: a commit up to this version removed it. It stays in storage until VACUUM.
 *   https://github.com/delta-io/delta/blob/master/PROTOCOL.md#add-file-and-remove-file
 * - later: a newer version adds it, so this version does not know it.
 * - writing: a write that has not committed yet put it there.
 * - orphan: the log never mentions the file, for example after a crash before the commit.
 */
export type FileState = 'active' | 'removed' | 'later' | 'writing' | 'orphan';

export type FileFact = {
  readonly path: string;
  readonly size: number;
  readonly createdAt: number;
  readonly state: FileState;
  readonly isDeletionVector: boolean;
  /** VACUUM deleted it. An active file that is gone makes this version unreadable. */
  readonly isGone: boolean;
  /** For a removed or orphan file: the first moment VACUUM may delete it. */
  readonly vacuumAfter?: number;
  /** Rows its deletion vector marks as deleted, in this version. */
  readonly deletedRows: number;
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
  readonly removedPaths: readonly string[];
  readonly hasCheckpoint: boolean;
  /** Files this version needs that VACUUM has deleted. Above 0, it cannot be read. */
  readonly missingFiles: number;
};

export type StorageTotals = {
  readonly files: number;
  readonly bytes: number;
  readonly activeBytes: number;
  /** Removed files, orphans and files of unfinished writes. */
  readonly otherBytes: number;
};

export type TableFacts = {
  readonly latestVersion: number;
  readonly version: number;
  /** In the order they were first written, including the ones VACUUM deleted. */
  readonly files: readonly FileFact[];
  /** Oldest first. */
  readonly commits: readonly CommitFact[];
  readonly storage: StorageTotals;
};

export function tableFacts(state: TableState, viewedVersion?: number): TableFacts {
  const latestVersion = state.log.at(-1)?.version ?? -1;
  const version = viewedVersion ?? latestVersion;
  const files = listFiles(state, version);
  return { latestVersion, version, files, commits: listCommits(state), storage: storageTotals(state) };
}

function listFiles(state: TableState, version: number): FileFact[] {
  const active = new Map<string, AddFile>();
  for (const file of replay(state.log, version)) {
    active.set(file.path, file);
    if (file.deletionVector) active.set(deletionVectorPath(file.deletionVector), file);
  }
  const adds = new Map<string, AddFile>();
  const removedAt = new Map<string, number>();
  const later = new Set<string>();
  for (const commit of state.log) {
    const isLater = commit.version > version;
    for (const action of commit.actions) {
      const change = 'add' in action ? action.add : 'remove' in action ? action.remove : null;
      if (change === null) continue;
      const vector = change.deletionVector ? deletionVectorPath(change.deletionVector) : null;
      if ('add' in action) {
        if (!adds.has(change.path) || !isLater) adds.set(change.path, action.add);
        if (isLater) {
          for (const path of [change.path, vector]) {
            if (path !== null && !removedAt.has(path)) later.add(path);
          }
        }
      } else if (!isLater) {
        const at = 'remove' in action ? (action.remove.deletionTimestamp ?? 0) : 0;
        removedAt.set(change.path, at);
        if (vector !== null) removedAt.set(vector, at);
      }
    }
  }
  const writing = new Set(state.openWrites.flatMap((write) => write.files.map((file) => file.path)));

  const describe = (file: TableState['disk'][number], isGone: boolean): FileFact => {
    const { path, size, createdAt } = file;
    const fileState: FileState = active.has(path)
      ? 'active'
      : removedAt.has(path)
        ? 'removed'
        : later.has(path)
          ? 'later'
          : writing.has(path)
            ? 'writing'
            : 'orphan';
    const isDeletionVector = file.kind === 'deletionVector';
    const add = isDeletionVector ? undefined : (active.get(path) ?? adds.get(path));
    const stats = add === undefined ? null : statsOf(add);
    const clock = fileState === 'removed' ? removedAt.get(path) : fileState === 'orphan' ? createdAt : undefined;
    return {
      path,
      size,
      createdAt,
      state: fileState,
      isDeletionVector,
      isGone,
      deletedRows: isDeletionVector ? 0 : (active.get(path)?.deletionVector?.cardinality ?? 0),
      ...(clock === undefined || isGone
        ? {}
        : { vacuumAfter: clock + state.settings.deletedFileRetentionMs }),
      ...(stats === null ? {} : { stats }),
    };
  };

  // Files of one write share a time, and their names start with a running number. This
  // puts a deleted file back where it was, as long as each write has its own time.
  return [
    ...state.disk.map((file) => describe(file, false)),
    ...state.vacuumed.map((file) => describe(file, true)),
  ].sort((a, b) => a.createdAt - b.createdAt || compare(a.path, b.path));
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Counts every file in storage, whether or not the table still uses it. */
export function storageTotals(state: TableState): StorageTotals {
  const used = new Set<string>();
  for (const file of replay(state.log, state.log.at(-1)?.version ?? -1)) {
    used.add(file.path);
    if (file.deletionVector) used.add(deletionVectorPath(file.deletionVector));
  }
  let bytes = 0;
  let activeBytes = 0;
  for (const file of state.disk) {
    bytes += file.size;
    if (used.has(file.path)) activeBytes += file.size;
  }
  return { files: state.disk.length, bytes, activeBytes, otherBytes: bytes - activeBytes };
}

function listCommits(state: TableState): CommitFact[] {
  const gone = new Set(state.vacuumed.map((file) => file.path));
  const checkpoints = new Set(state.checkpoints);
  // Logical files this version needs that are gone, kept up to date commit by commit.
  const missing = new Set<string>();

  return state.log.map((commit) => {
    const addedPaths: string[] = [];
    const removedPaths: string[] = [];
    for (const action of commit.actions) {
      if ('remove' in action) {
        removedPaths.push(action.remove.path);
        if (gone.size > 0) missing.delete(missingKey(action.remove));
      }
    }
    for (const action of commit.actions) {
      if ('add' in action) {
        const { path, deletionVector } = action.add;
        addedPaths.push(path);
        if (gone.has(path) || (deletionVector && gone.has(deletionVectorPath(deletionVector)))) {
          missing.add(missingKey(action.add));
        }
      }
    }
    const info = commit.actions.find((action) => 'commitInfo' in action)?.commitInfo;
    return {
      version: commit.version,
      fileName: commit.fileName,
      timestamp: commitTime(commit),
      ...(info === undefined ? {} : { operation: info.operation }),
      addedPaths,
      removedPaths,
      hasCheckpoint: checkpoints.has(commit.version),
      missingFiles: missing.size,
    };
  });
}

function missingKey({ path, deletionVector }: Pick<AddFile, 'path' | 'deletionVector'>): string {
  return deletionVector ? `${path}\n${deletionVectorPath(deletionVector)}` : path;
}
