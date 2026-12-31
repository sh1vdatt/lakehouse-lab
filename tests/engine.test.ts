import { describe, expect, it } from 'vitest';
import { apply, createInitialState } from '../src/engine/apply';
import { commitFileName, commitToText, replay } from '../src/engine/log';
import type {
  Action,
  AddFile,
  Commit,
  EngineEvent,
  FileStats,
  LogAction,
  TableState,
} from '../src/engine/types';

const T0 = Date.UTC(2026, 0, 1);
const create: Action = { type: 'createTable', at: T0, name: 'orders' };
const append = (fileCount: number, rowsPerFile = 100): Action => ({
  type: 'append',
  at: T0 + 1_000,
  fileCount,
  rowsPerFile,
});

function run(actions: readonly Action[], seed = 42) {
  let state = createInitialState(seed);
  const events: EngineEvent[] = [];
  for (const action of actions) {
    const result = apply(state, action);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

function readTable(state: TableState, version?: number) {
  const action: Action =
    version === undefined
      ? { type: 'read', at: T0 }
      : { type: 'read', at: T0, version };
  const event = apply(state, action).events[0];
  if (event?.type !== 'readCompleted') throw new Error(`Read failed: ${JSON.stringify(event)}`);
  return event;
}

const paths = (files: readonly { path: string }[]) => files.map((file) => file.path);

function addsIn(commit: Commit | undefined): AddFile[] {
  return (commit?.actions ?? []).flatMap((action) => ('add' in action ? [action.add] : []));
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('commits', () => {
  it('numbers versions up by one from 0, with 20-digit file names', () => {
    const { state } = run([create, append(1), append(1)]);
    expect(state.log.map((commit) => commit.version)).toEqual([0, 1, 2]);
    expect(state.log.map((commit) => commit.fileName)).toEqual([
      '00000000000000000000.json',
      '00000000000000000001.json',
      '00000000000000000002.json',
    ]);
    expect(commitFileName(1234)).toBe('00000000000000001234.json');
  });

  it('writes commitInfo, protocol and metaData in version 0, and no data files', () => {
    const { state } = run([create]);
    expect(state.log[0]?.actions.map((action) => Object.keys(action))).toEqual([
      ['commitInfo'],
      ['protocol'],
      ['metaData'],
    ]);
    expect(state.disk).toEqual([]);
    expect(readTable(state)).toMatchObject({ version: 0, filesScanned: 0, bytesRead: 0 });
  });

  it.each([1, 3, 50])('adds exactly one commit for an append of %i files', (fileCount) => {
    const before = run([create]).state;
    const after = apply(before, append(fileCount)).state;
    expect(after.log).toHaveLength(before.log.length + 1);
    expect(addsIn(after.log[1])).toHaveLength(fileCount);
    expect(new Set(paths(after.disk)).size).toBe(fileCount);
  });

  it('reports every file written before the commit', () => {
    const { state } = run([create]);
    expect(apply(state, append(3)).events.map((event) => event.type)).toEqual([
      'fileWritten',
      'fileWritten',
      'fileWritten',
      'committed',
    ]);
  });

  it('turns a commit into one JSON action per line', () => {
    const commit = run([create, append(3)]).state.log[1];
    if (commit === undefined) throw new Error('Missing commit');
    const lines = commitToText(commit).split('\n');
    expect(lines.map((line) => JSON.parse(line) as LogAction)).toEqual(commit.actions);
  });
});

describe('add actions', () => {
  it('has the required fields, and sizes that match the files on disk', () => {
    const { state } = run([create, append(2)]);
    const adds = addsIn(state.log[1]);
    for (const add of adds) {
      expect(add).toMatchObject({
        partitionValues: {},
        modificationTime: T0 + 1_000,
        dataChange: true,
      });
    }
    expect(adds.map(({ path, size }) => ({ path, size }))).toEqual(
      state.disk.map(({ path, size }) => ({ path, size })),
    );
  });

  it('stores stats as a JSON string, with order ids that carry on', () => {
    const { state } = run([create, append(2, 100), append(1, 1)]);
    const stats = state.log.flatMap(addsIn).map((add) => {
      expect(typeof add.stats).toBe('string');
      return JSON.parse(add.stats ?? '') as FileStats;
    });
    expect(stats.map((s) => s.numRecords)).toEqual([100, 100, 1]);
    expect(stats.map((s) => [s.minValues['order_id'], s.maxValues['order_id']])).toEqual([
      [1, 100],
      [101, 200],
      [201, 201],
    ]);
    for (const s of stats) expect(s.nullCount).toEqual({ order_id: 0, customer_id: 0, order_date: 0, amount: 0 });
    // One row means one value, so min and max are the same.
    expect(stats[2]?.minValues).toEqual(stats[2]?.maxValues);
  });
});

describe('reads', () => {
  it('never reads a file that is on disk but not committed', () => {
    const { state } = run([create, append(2)]);
    const orphan = { path: 'part-orphan.parquet', size: 999, createdAt: T0 };
    const withOrphan: TableState = { ...state, disk: [...state.disk, orphan] };
    expect(paths(readTable(withOrphan).activeFiles)).not.toContain(orphan.path);
    expect(readTable(withOrphan)).toEqual(readTable(state));
  });

  it('returns only the files of the version asked for', () => {
    const { state } = run([create, append(2), append(3)]);
    expect(readTable(state, 0).activeFiles).toEqual([]);
    expect(paths(readTable(state, 1).activeFiles)).toEqual(paths(state.disk.slice(0, 2)));
    expect(paths(readTable(state, 2).activeFiles)).toEqual(paths(state.disk));
    expect(readTable(state)).toEqual(readTable(state, 2));
  });

  it('counts whole files and their bytes', () => {
    const { state } = run([create, append(4)]);
    const result = readTable(state);
    expect(result.filesScanned).toBe(4);
    expect(result.bytesRead).toBe(state.disk.reduce((sum, file) => sum + file.size, 0));
  });

  it('does not change the state', () => {
    const { state } = run([create, append(1)]);
    expect(apply(state, { type: 'read', at: T0 }).state).toBe(state);
  });
});

describe('replay of a hand-written log', () => {
  const add = (path: string, size: number): LogAction => ({
    add: { path, partitionValues: {}, size, modificationTime: T0, dataChange: true },
  });
  const remove = (path: string): LogAction => ({ remove: { path, dataChange: true } });
  const commit = (version: number, ...actions: LogAction[]): Commit => ({
    version,
    fileName: commitFileName(version),
    actions,
  });
  const log = [
    commit(0, add('a', 10), add('b', 20)),
    commit(1, remove('a'), add('c', 30)),
    commit(2, add('b', 25)),
    commit(3, add('a', 11)),
  ];
  const filesAt = (version: number) =>
    Object.fromEntries(replay(log, version).map((file) => [file.path, file.size]));

  it('drops a removed file, but keeps it in older versions', () => {
    expect(filesAt(0)).toEqual({ a: 10, b: 20 });
    expect(filesAt(1)).toEqual({ b: 20, c: 30 });
  });

  it('lets the newest action for a file win', () => {
    expect(filesAt(2)).toEqual({ b: 25, c: 30 });
    expect(filesAt(3)).toEqual({ a: 11, b: 25, c: 30 });
  });

  it('applies commits in version order, however the log is listed', () => {
    expect(replay(log.toReversed(), 3)).toEqual(replay(log, 3));
  });
});

describe('errors', () => {
  const table = run([create, append(1)]).state;
  const empty = createInitialState(42);

  it.each<[string, TableState, Action, string]>([
    ['creating a table twice', table, create, 'TABLE_EXISTS'],
    ['appending with no table', empty, append(1), 'TABLE_NOT_FOUND'],
    ['reading with no table', empty, { type: 'read', at: T0 }, 'TABLE_NOT_FOUND'],
    ['reading a future version', table, { type: 'read', at: T0, version: 9 }, 'VERSION_NOT_FOUND'],
    ['reading version -1', table, { type: 'read', at: T0, version: -1 }, 'VERSION_NOT_FOUND'],
    ['appending no files', table, append(0), 'INVALID_APPEND'],
    ['appending part of a row', table, append(1, 1.5), 'INVALID_APPEND'],
  ])('reports %s and leaves the state alone', (_name, state, action, code) => {
    const result = apply(state, action);
    expect(result.events).toEqual([{ type: 'error', code, message: expect.any(String) as string }]);
    expect(result.state).toBe(state);
  });

  it('names the missing version and the latest one', () => {
    expect(apply(table, { type: 'read', at: T0, version: 9 }).events[0]).toMatchObject({
      message: 'Version 9 does not exist. The latest version is 1.',
    });
  });
});

describe('replayable runs', () => {
  const actions: Action[] = [create, append(3), append(2), { type: 'read', at: T0 }];

  it('gives an identical result for the same seed and actions', () => {
    expect(run(actions, 7)).toEqual(run(actions, 7));
  });

  it('gives different files for a different seed', () => {
    expect(paths(run(actions, 7).state.disk)).not.toEqual(paths(run(actions, 8).state.disk));
  });

  it('never changes the input state or action', () => {
    let state = createInitialState(42);
    for (const action of actions) {
      const copy = structuredClone(state);
      // Writing to a frozen object throws, so any mutation fails the test.
      const result = apply(deepFreeze(state), deepFreeze(action));
      expect(state).toEqual(copy);
      state = result.state;
    }
  });
});
