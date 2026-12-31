import { describe, expect, it } from 'vitest';
import { listCommitsNewestFirst, listStoredFiles, storageTotals } from '../src/engine/inspect';
import { sessionReducer, startSession } from '../src/ui/session';
import type { SessionAction } from '../src/ui/session';

const play = (...actions: SessionAction[]) => actions.reduce(sessionReducer, startSession());

describe('session', () => {
  it('starts with a created, empty table', () => {
    const { table, error } = startSession();
    expect(error).toBeNull();
    expect(table.log).toHaveLength(1);
    expect(storageTotals(table)).toEqual({ files: 0, bytes: 0 });
  });

  it('adds 1 or 20 files in one commit, with the same number of rows', () => {
    const rows = (action: SessionAction) =>
      listStoredFiles(play(action).table).reduce((sum, f) => sum + (f.stats?.numRecords ?? 0), 0);
    const { table } = play('addBigFile', 'addTinyFiles');
    expect(listCommitsNewestFirst(table).map((c) => c.addedPaths.length)).toEqual([20, 1, 0]);
    expect(rows('addBigFile')).toBe(1_000_000);
    expect(rows('addTinyFiles')).toBe(1_000_000);
  });

  it('moves the clock forward with each action', () => {
    const times = play('addBigFile', 'addTinyFiles').table.log.flatMap((commit) =>
      commit.actions.flatMap((a) => ('commitInfo' in a ? [a.commitInfo.timestamp] : [])),
    );
    const start = Date.UTC(2026, 0, 1);
    expect(times).toEqual([start, start + 60_000, start + 120_000]);
  });

  it('resets to exactly the same start, and replays the same clicks identically', () => {
    expect(play('addBigFile', 'reset')).toEqual(startSession());
    expect(play('addBigFile', 'reset', 'addTinyFiles')).toEqual(play('addTinyFiles'));
  });
});
