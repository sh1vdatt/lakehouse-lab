import { describe, expect, it } from 'vitest';
import { apply, createInitialState } from '../src/engine/apply';
import { listCommitsNewestFirst, listStoredFiles, storageTotals } from '../src/engine/inspect';
import { commitFileName, replay } from '../src/engine/log';
import type { Action, Commit, LogAction, TableState } from '../src/engine/types';

const T0 = Date.UTC(2026, 0, 1);

function build(...appends: number[]): TableState {
  const actions: Action[] = [
    { type: 'createTable', at: T0, name: 'orders' },
    ...appends.map((fileCount, index): Action => ({
      type: 'append',
      at: T0 + (index + 1) * 1_000,
      fileCount,
      rowsPerFile: 100,
    })),
  ];
  return actions.reduce((state, action) => apply(state, action).state, createInitialState(42));
}

const add = (path: string, size = 10): LogAction => ({
  add: { path, partitionValues: {}, size, modificationTime: T0, dataChange: true },
});
const remove = (path: string): LogAction => ({ remove: { path, dataChange: true } });
const commit = (version: number, ...actions: LogAction[]): Commit => ({
  version,
  fileName: commitFileName(version),
  actions,
});
const table = (paths: string[], ...log: Commit[]): TableState => ({
  randomState: 0,
  disk: paths.map((path) => ({ path, size: 10, createdAt: T0 })),
  log,
});

describe('commitInfo', () => {
  it('comes first in every commit, with the time and operation', () => {
    const { log } = build(2);
    expect(log.map((entry) => entry.actions[0])).toEqual([
      {
        commitInfo: {
          timestamp: T0,
          operation: 'CREATE TABLE',
          operationParameters: {
            isManaged: 'true',
            description: null,
            partitionBy: '[]',
            properties: '{}',
          },
        },
      },
      {
        commitInfo: {
          timestamp: T0 + 1_000,
          operation: 'WRITE',
          operationParameters: { mode: 'Append', partitionBy: '[]' },
        },
      },
    ]);
    for (const entry of log) {
      expect(entry.actions.filter((action) => 'commitInfo' in action)).toHaveLength(1);
    }
  });

  it('is ignored by replay', () => {
    const { log } = build(2, 3);
    const without = log.map((entry) => ({
      ...entry,
      actions: entry.actions.filter((action) => !('commitInfo' in action)),
    }));
    expect(replay(log, 2)).toHaveLength(5);
    expect(replay(log, 2)).toEqual(replay(without, 2));

    // Even a commitInfo that names a real file must not change the result.
    const misleading = commit(3, {
      commitInfo: {
        timestamp: T0,
        operation: 'DELETE',
        operationParameters: { path: replay(log, 2)[0]?.path ?? '' },
      },
    });
    expect(replay([...log, misleading], 3)).toEqual(replay(log, 2));
  });
});

describe('listStoredFiles', () => {
  it('marks files as active, removed or orphan', () => {
    const state = table(
      ['kept', 'gone', 'orphan'],
      commit(0, add('kept'), add('gone')),
      commit(1, remove('gone')),
    );
    expect(listStoredFiles(state).map((file) => [file.path, file.state])).toEqual([
      ['kept', 'active'],
      ['gone', 'removed'],
      ['orphan', 'orphan'],
    ]);
  });

  it('marks a file that was removed and added back as active', () => {
    const state = table(['a'], commit(0, add('a')), commit(1, remove('a')), commit(2, add('a')));
    expect(listStoredFiles(state)[0]?.state).toBe('active');
  });

  it('lists only files in storage, not every file the log mentions', () => {
    const state = table(['b'], commit(0, add('a'), add('b')), commit(1, remove('a')));
    expect(listStoredFiles(state).map((file) => file.path)).toEqual(['b']);
  });

  it('treats every file as an orphan when there is no log', () => {
    expect(listStoredFiles(table(['a']))[0]?.state).toBe('orphan');
  });

  it('returns parsed stats, and none when the log has none', () => {
    const [first, second] = listStoredFiles(build(2));
    expect(first?.stats).toMatchObject({ numRecords: 100, minValues: { order_id: 1 } });
    expect(second?.stats).toMatchObject({ maxValues: { order_id: 200 } });
    expect(listStoredFiles(table(['a'], commit(0, add('a'))))[0]).not.toHaveProperty('stats');
  });
});

describe('storageTotals', () => {
  it('is zero for a new table', () => {
    expect(storageTotals(build())).toEqual({ files: 0, bytes: 0 });
  });

  it('still counts removed files and orphans', () => {
    const state = table(['a', 'b', 'c'], commit(0, add('a'), add('b')), commit(1, remove('a')));
    expect(storageTotals(state)).toEqual({ files: 3, bytes: 30 });
  });
});

describe('listCommitsNewestFirst', () => {
  it('gives version, operation and added files, newest first', () => {
    const state = build(1, 20);
    const commits = listCommitsNewestFirst(state);
    expect(commits.map((c) => [c.version, c.operation, c.addedPaths.length])).toEqual([
      [2, 'WRITE', 20],
      [1, 'WRITE', 1],
      [0, 'CREATE TABLE', 0],
    ]);
    expect(commits[0]?.fileName).toBe('00000000000000000002.json');
    expect(commits[0]?.addedPaths).toEqual(state.disk.slice(1).map((file) => file.path));
  });

  it('counts adds only, and copes with a commit that has no commitInfo', () => {
    const state = table(['a', 'b'], commit(0, add('a')), commit(1, remove('a'), add('b')));
    expect(listCommitsNewestFirst(state)[0]).toEqual({
      version: 1,
      fileName: commitFileName(1),
      addedPaths: ['b'],
    });
  });
});
