import type { AddFile, Commit } from './types';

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
 * The protocol identifies a file by path plus deletion vector id. Deletion vectors
 * are not simulated yet, so the path alone is the key here.
 *
 * Only `add` and `remove` matter here. `commitInfo` describes the commit and never
 * changes which files are active.
 *
 * Order inside one commit does not matter: a commit must not hold two actions that
 * reconcile with each other, such as an add and a remove of the same file.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#delta-log-entries-1
 */
export function replay(log: readonly Commit[], version: number): AddFile[] {
  const active = new Map<string, AddFile>();
  const commits = log
    .filter((commit) => commit.version <= version)
    .sort((a, b) => a.version - b.version);

  for (const commit of commits) {
    for (const action of commit.actions) {
      if ('add' in action) active.set(action.add.path, action.add);
      else if ('remove' in action) active.delete(action.remove.path);
    }
  }
  return [...active.values()];
}
