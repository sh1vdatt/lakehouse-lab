import { describe, expect, it } from 'vitest';
import { apply } from '../src/engine/apply';
import { storageTotals, tableFacts } from '../src/engine/inspect';
import type { WriteInput } from '../src/engine/types';
import { DAY, event, load, loads, query, runFrom, table } from './helpers';

// Files 1 to 4 hold order ids 1-1000, 1001-2000, 2001-3000 and 3001-4000.
// OPTIMIZE only takes files under the minimum size: the two small ones at the end.
const settings = { optimizeMinFileSize: 15_000 };
const start = table(settings, ...loads(4, 1_000), load(100), load(100));

const append: WriteInput = { kind: 'append', fileCount: 1, rowsPerFile: 10 };
const ids = (min: number, max = min) => ({ column: 'order_id', min, max });
const deleteBig: WriteInput = { kind: 'delete', filter: ids(5) };
const deleteOther: WriteInput = { kind: 'delete', filter: ids(1_500) };
const deleteSmall: WriteInput = { kind: 'delete', filter: ids(4_050) };
const deleteWholeFile: WriteInput = { kind: 'delete', filter: ids(1, 1_000) };
const update: WriteInput = { kind: 'update', filter: ids(7) };
const optimize: WriteInput = { kind: 'optimize' };

function race(winner: WriteInput, loser: WriteInput) {
  const begun = runFrom(
    start.state,
    start.now,
    { type: 'beginWrite', id: 'loser', write: loser },
    { type: 'beginWrite', id: 'winner', write: winner },
    { type: 'commitWrite', id: 'winner' },
  );
  const end = runFrom(begun.state, begun.now, { type: 'commitWrite', id: 'loser' });
  const conflict = end.events.find((entry) => entry.type === 'conflict');
  return { ...end, result: conflict?.type === 'conflict' ? conflict.name : 'commits' };
}

describe('two writers', () => {
  it.each<[string, WriteInput, WriteInput, string]>([
    ['append, append', append, append, 'commits'],
    ['append, OPTIMIZE', append, optimize, 'commits'],
    ['OPTIMIZE, append', optimize, append, 'commits'],
    // Even a plain append. Only the default level of Databricks lets these two commit.
    ['append, DELETE', append, deleteBig, 'ConcurrentAppendException'],
    ['append, UPDATE', append, update, 'ConcurrentAppendException'],
    ['DELETE, append', deleteBig, append, 'commits'],
    ['UPDATE, append', update, append, 'commits'],
    ['DELETE, DELETE on the same file', deleteBig, deleteBig, 'ConcurrentAppendException'],
    // No partitions, so Delta does not look at which files the winner rewrote.
    ['DELETE, DELETE on another file', deleteBig, deleteOther, 'ConcurrentAppendException'],
    ['UPDATE, DELETE', update, deleteOther, 'ConcurrentAppendException'],
    ['DELETE, UPDATE', deleteOther, update, 'ConcurrentAppendException'],
    ['UPDATE, UPDATE', update, update, 'ConcurrentAppendException'],
    // A delete of a whole file adds nothing, so only the files that were read matter.
    ['whole-file DELETE, DELETE on the same file', deleteWholeFile, deleteBig, 'ConcurrentDeleteReadException'],
    ['whole-file DELETE, DELETE on another file', deleteWholeFile, deleteOther, 'commits'],
    ['OPTIMIZE, DELETE on the same file', optimize, deleteSmall, 'ConcurrentAppendException'],
    ['OPTIMIZE, DELETE on another file', optimize, deleteBig, 'ConcurrentAppendException'],
    // OPTIMIZE changes no data, so as the loser it is only checked for files it read.
    ['DELETE, OPTIMIZE on the same file', deleteSmall, optimize, 'ConcurrentDeleteReadException'],
    ['DELETE, OPTIMIZE on another file', deleteBig, optimize, 'commits'],
    ['UPDATE, OPTIMIZE on another file', update, optimize, 'commits'],
    ['OPTIMIZE, OPTIMIZE', optimize, optimize, 'ConcurrentDeleteReadException'],
  ])('%s: %s', (_name, winner, loser, expected) => {
    expect(race(winner, loser).result).toBe(expected);
  });

  it('lets a loser without a conflict take the next version, with its files', () => {
    const { state, events } = race(append, append);
    expect(event(events, 'committed')).toMatchObject({ version: 8, commitsOvertaken: 1 });
    expect(query(state).rows).toBe(4_220);
    expect(state.openWrites).toEqual([]);
  });

  it('turns the files of a failed write into orphans', () => {
    const { state } = race(deleteBig, deleteOther);
    expect(state.log).toHaveLength(8);
    expect(tableFacts(state).files.filter((file) => file.state === 'orphan')).toHaveLength(1);
    expect(query(state).rows).toBe(4_199);
  });
});

describe('a crash before the commit', () => {
  const begun = runFrom(start.state, start.now, { type: 'beginWrite', id: 'job', write: append });
  const crashed = runFrom(begun.state, begun.now, { type: 'crashWrite', id: 'job' });
  const states = (state: typeof begun.state) => tableFacts(state).files.map((file) => file.state);

  it('is invisible to readers, but takes up space', () => {
    expect(states(begun.state)).toContain('writing');
    expect(states(crashed.state)).toContain('orphan');
    for (const { state } of [begun, crashed]) {
      expect(query(state).rows).toBe(4_200);
      expect(storageTotals(state).otherBytes).toBeGreaterThan(0);
    }
  });

  it('leaves orphans that only VACUUM removes, after the retention period', () => {
    const file = crashed.state.disk.at(-1);
    const vacuum = (at: number) => event(apply(crashed.state, { type: 'vacuum', at }).events, 'vacuumed').paths;
    expect(vacuum((file?.createdAt ?? 0) + 7 * DAY)).toEqual([]);
    expect(vacuum((file?.createdAt ?? 0) + 7 * DAY + 1)).toEqual([file?.path]);
  });

  it('reports unknown and duplicate writes', () => {
    expect(runFrom(start.state, 0, { type: 'commitWrite', id: 'x' }).events[0]).toMatchObject({ code: 'WRITE_NOT_FOUND' });
    expect(runFrom(start.state, 0, { type: 'crashWrite', id: 'x' }).events[0]).toMatchObject({ code: 'WRITE_NOT_FOUND' });
    expect(runFrom(begun.state, 0, { type: 'beginWrite', id: 'job', write: append }).events[0]).toMatchObject({ code: 'WRITE_EXISTS' });
  });
});

describe('retries', () => {
  const batch = (version?: number, appId = 'nightly') => ({
    ...load(1_000),
    firstOrderId: 1,
    ...(version === undefined ? {} : { txn: { appId, version } }),
  }) as ReturnType<typeof load>;

  it('a blind retry duplicates the rows', () => {
    expect(query(table({}, batch(), batch()).state).rows).toBe(2_000);
  });

  it.each([
    [5, 'skips', 1_000],
    [4, 'skips', 1_000],
    [6, 'writes', 2_000],
  ])('after version 5, a retry with version %i %s', (version, _what, rows) => {
    const { state, events } = table({}, batch(5), batch(version));
    expect(query(state).rows).toBe(rows);
    expect(events.some((entry) => entry.type === 'writeSkipped')).toBe(rows === 1_000);
  });

  it('keeps applications apart, and stores the id in the same commit as the data', () => {
    const { state } = table({}, batch(5), batch(5, 'other'));
    expect(query(state).rows).toBe(2_000);
    expect(state.log[1]?.actions.map((action) => Object.keys(action)[0])).toEqual(['commitInfo', 'txn', 'add']);
  });

  it('fails when two runs of the same job race', () => {
    const write = { kind: 'append', fileCount: 1, rowsPerFile: 10, txn: { appId: 'a', version: 1 } } as const;
    expect(race(write, write).result).toBe('ConcurrentTransactionException');
  });
});
