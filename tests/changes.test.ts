import { describe, expect, it } from 'vitest';
import { apply } from '../src/engine/apply';
import { storageTotals, tableFacts } from '../src/engine/inspect';
import { commitFileName, replay, statsOf } from '../src/engine/log';
import type { AddFile, DeletionVector, LogAction } from '../src/engine/types';
import { addsIn, DAY, event, load, loads, query, runFrom, table } from './helpers';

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

  it.each([false, true])('counts a row once when two deletes overlap (deletion vectors: %s)', (deletionVectors) => {
    const { state, events } = table({ deletionVectors }, load(1_000), { type: 'delete', filter: ids(200, 700) }, { type: 'delete', filter: ids(651, 760) }, { type: 'delete', filter: ids(1, 100) });
    expect(events.flatMap((entry) => (entry.type === 'rowsChanged' ? [entry.rows] : []))).toEqual([501, 60, 100]);
    expect(query(state).rows).toBe(339);
  });

  it('does not delete the same row twice, even after OPTIMIZE', () => {
    const once = table({}, ...loads(2, 1_000), { type: 'delete', filter: ids(5) }, { type: 'optimize' });
    const twice = runFrom(once.state, once.now, { type: 'delete', filter: ids(5) });
    expect(twice.events).toEqual([{ type: 'nothingToChange' }]);
    expect(twice.state).toBe(once.state);
  });

  it('finds one row for one id after Z-order has mixed the ids', () => {
    const { events } = table({ optimizeTargetFileSize: 21_000 }, ...loads(16, 1_000), { type: 'optimize', zOrderBy: ['amount'] }, { type: 'delete', filter: ids(77) });
    expect(event(events, 'rowsChanged').rows).toBe(1);
  });

  it('refuses a filter it cannot use', () => {
    for (const filter of [ids(5, 1), { column: 'order_date', min: 'a', max: 'b' }, { column: 'x', min: 1, max: 2 }]) {
      expect(table({}, load(10), { type: 'delete', filter }).events.at(-1)).toMatchObject({ code: 'INVALID_FILTER' });
    }
  });
});

describe('DELETE with deletion vectors', () => {
  const base = table({ deletionVectors: true }, load(1_000_000));
  const one = runFrom(base.state, base.now, { type: 'delete', filter: ids(500) });
  const two = runFrom(one.state, one.now, { type: 'delete', filter: ids(501) });

  it('writes a small vector, and leaves the data file in place', () => {
    expect(event(one.events, 'rowsChanged')).toMatchObject({ rows: 1, bytesWritten: 1_000 });
    expect(query(one.state)).toMatchObject({ rows: 999_999, filesScanned: 1, bytesRead: 20_001_000 });
    expect(query(one.state).cost.deletionVectorMs).toBe(10);
  });

  it('removes and adds the same path in one commit, under different vector ids', () => {
    const actions = two.state.log[3]?.actions ?? [];
    const removed = actions.flatMap((action) => ('remove' in action ? [action.remove] : []))[0];
    const added = actions.flatMap((action) => ('add' in action ? [action.add] : []))[0];
    expect(removed?.path).toBe(added?.path);
    expect(removed?.deletionVector?.pathOrInlineDv).not.toBe(added?.deletionVector?.pathOrInlineDv);
    expect(added?.deletionVector?.cardinality).toBe(2);
  });

  it('gives each version its own row count', () => {
    expect([1, 2, 3].map((version) => query(two.state, { version }).rows)).toEqual([1_000_000, 999_999, 999_998]);
  });

  it('keeps the physical row count and marks the bounds as wide', () => {
    const [file] = addsIn(two.state, 3);
    expect(file && statsOf(file)).toMatchObject({ numRecords: 1_000_000, tightBounds: false });
  });

  it('needs reader 3, writer 7 and the feature in both lists', () => {
    expect(base.state.log[0]?.actions).toContainEqual({
      protocol: { minReaderVersion: 3, minWriterVersion: 7, readerFeatures: ['deletionVectors'], writerFeatures: ['deletionVectors', 'appendOnly', 'invariants'] },
    });
  });

  it('is cleaned up by a purge, even for a single file', () => {
    expect(runFrom(two.state, two.now, { type: 'optimize' }).events).toEqual([{ type: 'nothingToOptimize' }]);
    const purged = runFrom(two.state, two.now, { type: 'optimize', purge: true });
    expect(query(purged.state)).toMatchObject({ rows: 999_998, cost: { deletionVectorMs: 0 } });
    expect(runFrom(purged.state, purged.now, { type: 'optimize', purge: true }).events).toEqual([{ type: 'nothingToOptimize' }]);
  });

  it('gets tight bounds again in the clean-up', () => {
    const { state } = table({ deletionVectors: true }, load(1_000), { type: 'delete', filter: ids(101, 150) }, { type: 'delete', filter: ids(1, 100) }, { type: 'delete', filter: ids(990, 2_000) }, { type: 'optimize', purge: true });
    const [file] = addsIn(state, 5);
    expect(file && statsOf(file)).toMatchObject({ numRecords: 839, minValues: { order_id: 151 }, maxValues: { order_id: 989 } });
  });

  it('shares one file between the vectors of a commit, and VACUUM keeps it while one is in use', () => {
    const both = table({ deletionVectors: true }, ...loads(2, 1_000), { type: 'delete', filter: ids(991, 1_010) });
    const vectors = addsIn(both.state, 3).map((file) => file.deletionVector);
    expect(both.state.disk.filter((file) => file.kind === 'deletionVector')).toHaveLength(1);
    expect(new Set(vectors.map((vector) => vector?.pathOrInlineDv)).size).toBe(1);
    expect(new Set(vectors.map((vector) => vector?.offset)).size).toBe(2);
    // The first data file goes. The second one still needs its vector.
    const later = runFrom(both.state, both.now, { type: 'delete', filter: ids(1, 1_000) });
    const vacuumed = runFrom(later.state, later.now + 8 * DAY, { type: 'vacuum' });
    expect(event(vacuumed.events, 'vacuumed').paths).toHaveLength(1);
    expect(query(vacuumed.state).rows).toBe(990);
  });

  it('is cleaned up by OPTIMIZE too, once more than 5% of a file is deleted', () => {
    const run = (last: number) =>
      table({ deletionVectors: true, optimizeMinFileSize: 1 }, load(1_000), load(1_000), { type: 'delete', filter: ids(1, last) }, { type: 'delete', filter: ids(1_001, 1_000 + last) }, { type: 'optimize' });
    expect(run(50).events.at(-1)?.type).toBe('nothingToOptimize');
    expect(query(run(51).state)).toMatchObject({ rows: 1_898, filesScanned: 1 });
  });

  it('VACUUM deletes an old vector but keeps the data file it belonged to', () => {
    const later = runFrom(two.state, two.now + 8 * DAY, { type: 'vacuum' });
    expect(event(later.events, 'vacuumed').paths).toHaveLength(1);
    expect(query(later.state).rows).toBe(999_998);
    expect(apply(later.state, { type: 'read', version: 2, at: 0 }).events[0]).toMatchObject({ code: 'FILES_MISSING' });
    expect(tableFacts(later.state).commits.map((commit) => commit.missingFiles)).toEqual([0, 0, 1, 0]);
  });

  it('drops the file when every row is deleted', () => {
    const { state } = table({ deletionVectors: true }, load(10), load(10), { type: 'delete', filter: ids(1, 10) });
    expect(query(state)).toMatchObject({ rows: 10, filesScanned: 1 });
    expect(storageTotals(state).files).toBe(2);
  });
});

describe('UPDATE', () => {
  it.each([false, true])('keeps the row count (deletion vectors: %s)', (deletionVectors) => {
    const { state, events } = table({ deletionVectors }, load(1_000), { type: 'update', filter: ids(10, 19) });
    expect(query(state).rows).toBe(1_000);
    expect(event(events, 'rowsChanged')).toMatchObject({ operation: 'UPDATE', rows: 10 });
    expect(query(state).filesScanned).toBe(deletionVectors ? 2 : 1);
  });

  it('can be followed by a delete of the same row', () => {
    const { state } = table({ deletionVectors: true }, load(1_000), { type: 'update', filter: ids(10) }, { type: 'delete', filter: ids(10) });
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
