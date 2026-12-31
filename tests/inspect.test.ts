import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/engine/apply';
import { storageTotals, tableFacts } from '../src/engine/inspect';
import { commitFileName, replay } from '../src/engine/log';
import type { Commit, LogAction, TableState } from '../src/engine/types';
import { load, T0, table as build } from './helpers';

const add = (path: string, size = 10): LogAction => ({
  add: { path, partitionValues: {}, size, modificationTime: T0, dataChange: true },
});
const remove = (path: string): LogAction => ({ remove: { path, dataChange: true } });
const commit = (version: number, ...actions: LogAction[]): Commit => ({ version, fileName: commitFileName(version), actions });
const table = (paths: string[], ...log: Commit[]): TableState => ({
  ...createInitialState(0),
  disk: paths.map((path) => ({ path, size: 10, createdAt: T0 })),
  log,
});
const states = (state: TableState) => Object.fromEntries(tableFacts(state).files.map((file) => [file.path, file.state]));

describe('commitInfo', () => {
  it('comes first in every commit, with the time and operation', () => {
    const { log } = build({}, load(10)).state;
    expect(log.map((entry) => entry.actions[0])).toEqual([
      {
        commitInfo: {
          timestamp: T0,
          operation: 'CREATE TABLE',
          operationParameters: { isManaged: 'true', description: null, partitionBy: '[]', clusterBy: '[]', properties: '{}' },
        },
      },
      {
        commitInfo: {
          timestamp: T0 + 60_000,
          operation: 'WRITE',
          operationParameters: { mode: 'Append', partitionBy: '[]' },
          isBlindAppend: true,
        },
      },
    ]);
  });

  it('is ignored by replay', () => {
    const { log } = build({}, load(10, 2), load(10, 3)).state;
    const without = log.map((entry) => ({ ...entry, actions: entry.actions.filter((action) => !('commitInfo' in action)) }));
    expect(replay(log, 2)).toHaveLength(5);
    expect(replay(log, 2)).toEqual(replay(without, 2));
  });
});

describe('file states', () => {
  it('marks files as active, removed or orphan', () => {
    const state = table(['kept', 'gone', 'lost'], commit(0, add('kept'), add('gone')), commit(1, remove('gone')));
    expect(states(state)).toEqual({ kept: 'active', gone: 'removed', lost: 'orphan' });
  });

  it('marks a file that was removed and added back as active', () => {
    expect(states(table(['a'], commit(0, add('a')), commit(1, remove('a')), commit(2, add('a'))))).toEqual({ a: 'active' });
  });

  it('treats every file as an orphan when there is no log', () => {
    expect(states(table(['a']))).toEqual({ a: 'orphan' });
  });
});

describe('storage and commits', () => {
  it('counts removed files and orphans as storage', () => {
    const state = table(['a', 'b', 'c'], commit(0, add('a'), add('b')), commit(1, remove('a')));
    expect(storageTotals(state)).toEqual({ files: 3, bytes: 30 });
    expect(storageTotals(createInitialState(1))).toEqual({ files: 0, bytes: 0 });
  });

  it('describes commits, and copes with one that has no commitInfo', () => {
    const state = table(['a', 'b'], commit(0, add('a')), commit(1, remove('a'), add('b')));
    expect(tableFacts(state).commits[1]).toEqual({
      version: 1,
      fileName: commitFileName(1),
      timestamp: 0,
      addedPaths: ['b'],
      hasCheckpoint: false,
    });
  });
});
