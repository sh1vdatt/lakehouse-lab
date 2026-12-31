import { describe, expect, it } from 'vitest';
import { commitFileName, replay, statsOf } from '../src/engine/log';
import type { AddFile, DeletionVector, LogAction } from '../src/engine/types';
import { addsIn, event, load, loads, query, runFrom, table } from './helpers';

const ids = (min: number, max = min) => ({ column: 'order_id', min, max });

describe('DELETE by rewriting files (copy-on-write)', () => {
  it('rewrites the whole file for one row', () => {
    const { state, events } = table({}, load(1_000_000), { type: 'delete', filter: ids(500) });
    expect(event(events, 'rowsChanged')).toMatchObject({ rows: 1, filesTouched: 1, bytesWritten: 20_000_980 });
    expect(query(state).rows).toBe(999_999);
    expect(state.log[2]?.actions.map((action) => Object.keys(action)[0])).toEqual(['commitInfo', 'remove', 'add']);
  });

  it('touches only files whose range matches, and drops a file that ends up empty', () => {
    const { state, events } = table({}, ...loads(3, 1_000), { type: 'delete', filter: ids(1_001, 2_000) });
    expect(event(events, 'rowsChanged')).toMatchObject({ rows: 1_000, filesTouched: 1, bytesWritten: 0 });
    expect(query(state)).toMatchObject({ rows: 2_000, filesScanned: 2 });
  });

  it('moves the bounds when an end of the range goes', () => {
    const { state } = table({}, load(1_000), { type: 'delete', filter: ids(1, 100) }, { type: 'delete', filter: ids(901, 1_000) });
    const [file] = addsIn(state, 3);
    expect(file && statsOf(file)).toMatchObject({ numRecords: 800, minValues: { order_id: 101 }, maxValues: { order_id: 900 } });
  });

  it('does not delete the same row twice, even after OPTIMIZE', () => {
    const once = table({}, ...loads(2, 1_000), { type: 'delete', filter: ids(5) }, { type: 'optimize' });
    const twice = runFrom(once.state, once.now, { type: 'delete', filter: ids(5) });
    expect(twice.events).toEqual([{ type: 'nothingToChange' }]);
    expect(twice.state).toBe(once.state);
  });

  it('refuses a filter it cannot use', () => {
    for (const filter of [ids(5, 1), { column: 'order_date', min: 'a', max: 'b' }, { column: 'x', min: 1, max: 2 }]) {
      expect(table({}, load(10), { type: 'delete', filter }).events.at(-1)).toMatchObject({ code: 'INVALID_FILTER' });
    }
  });
});

describe('UPDATE', () => {
  it('keeps the row count', () => {
    const { state, events } = table({}, load(1_000), { type: 'update', filter: ids(10, 19) });
    expect(query(state)).toMatchObject({ rows: 1_000, filesScanned: 1 });
    expect(event(events, 'rowsChanged')).toMatchObject({ operation: 'UPDATE', rows: 10 });
  });

  it('can be followed by a delete of the same row', () => {
    const { state } = table({}, load(1_000), { type: 'update', filter: ids(10) }, { type: 'delete', filter: ids(10) });
    expect(query(state).rows).toBe(999);
  });
});

describe('replay with deletion vectors', () => {
  const vector = (id: string): DeletionVector => ({ storageType: 'u', pathOrInlineDv: id, offset: 1, sizeInBytes: 1, cardinality: 1 });
  const file = (dv?: string): AddFile => ({ path: 'a', partitionValues: {}, size: 1, modificationTime: 0, dataChange: true, ...(dv ? { deletionVector: vector(dv) } : {}) });
  const add = (dv?: string): LogAction => ({ add: file(dv) });
  const remove = (dv?: string): LogAction => ({ remove: { path: 'a', dataChange: true, ...(dv ? { deletionVector: vector(dv) } : {}) } });

  it.each([['remove first', false], ['add first', true]])('does not depend on order in a commit: %s', (_name, reversed) => {
    const second = [remove(), add('one')];
    const third = [remove('one'), add('two')];
    const log = [[add()], reversed ? second.toReversed() : second, reversed ? third.toReversed() : third].map((actions, version) => ({ version, fileName: commitFileName(version), actions }));
    expect(replay(log, 0)).toEqual([file()]);
    expect(replay(log, 1)).toEqual([file('one')]);
    expect(replay(log, 2)).toEqual([file('two')]);
  });
});
