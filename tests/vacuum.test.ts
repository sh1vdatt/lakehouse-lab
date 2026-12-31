import { describe, expect, it } from 'vitest';
import { apply } from '../src/engine/apply';
import { tableFacts } from '../src/engine/inspect';
import { commitToText } from '../src/engine/log';
import { DAY, event, load, loads, query, runFrom, table } from './helpers';

const done = table({}, ...loads(20, 1_000), { type: 'optimize' });
const removedAt = done.now - 60_000;
const vacuumAt = (at: number, state = done.state, dryRun = false) => apply(state, { type: 'vacuum', at, dryRun });

describe('VACUUM', () => {
  it('deletes nothing straight after OPTIMIZE', () => {
    expect(vacuumAt(done.now).events).toEqual([{ type: 'vacuumed', dryRun: false, paths: [], bytes: 0 }]);
  });

  it('keeps a removed file exactly at the threshold, and deletes it 1 ms later', () => {
    expect(event(vacuumAt(removedAt + 7 * DAY).events, 'vacuumed').paths).toHaveLength(0);
    expect(event(vacuumAt(removedAt + 7 * DAY + 1).events, 'vacuumed').paths).toHaveLength(20);
  });

  it('starts the clock at removal, so an old file removed today is kept', () => {
    const old = table({}, ...loads(5, 1_000));
    const late = runFrom(old.state, old.now + 30 * DAY, { type: 'optimize' }, { type: 'vacuum' });
    expect(event(late.events, 'vacuumed').paths).toHaveLength(0);
  });

  it('leaves the log alone, and remembers what it deleted and when', () => {
    const at = removedAt + 8 * DAY;
    const { state } = vacuumAt(at);
    expect(state.log).toBe(done.state.log);
    expect(state.vacuumed).toHaveLength(20);
    expect(state.vacuumed[0]?.vacuumedAt).toBe(at);
    expect(state.disk).toHaveLength(1);
  });

  it('only lists files in a dry run', () => {
    const { state, events } = vacuumAt(removedAt + 8 * DAY, done.state, true);
    expect(event(events, 'vacuumed')).toMatchObject({ dryRun: true, bytes: 20 * 21_000 });
    expect(state).toBe(done.state);
  });

  it('follows the table property', () => {
    const short = table({ deletedFileRetentionMs: DAY }, ...loads(3, 10), { type: 'optimize' });
    expect(event(runFrom(short.state, short.now + 2 * DAY, { type: 'vacuum' }).events, 'vacuumed').paths).toHaveLength(3);
    expect(commitToText(short.state.log[0] ?? { version: 0, fileName: '', actions: [] })).toContain('interval 24 hours');
  });

  it('never deletes a file the latest version uses', () => {
    const later = vacuumAt(removedAt + 400 * DAY).state;
    expect(query(later).rows).toBe(20_000);
  });
});

describe('time travel', () => {
  const vacuumed = vacuumAt(removedAt + 8 * DAY).state;

  it('works before VACUUM and fails after it, naming how many files are gone', () => {
    expect(query(done.state, { version: 12 }).rows).toBe(12_000);
    expect(apply(vacuumed, { type: 'read', version: 12, at: 0 }).events).toEqual([
      { type: 'error', code: 'FILES_MISSING', message: 'Version 12 needs 12 files, but 12 are gone. VACUUM deleted what this version needs.' },
    ]);
  });

  it('marks the versions that lost files', () => {
    const { commits } = tableFacts(vacuumed);
    expect(commits.map((commit) => commit.missingFiles)).toEqual([...Array.from({ length: 21 }, (_, i) => i), 0]);
  });

  it('is blocked past the retention period on newer engines, except for the latest version', () => {
    const { state, now } = table({ blockTimeTravelPastRetention: true }, load(10), load(10), load(10));
    const readAt = (version: number, at: number) => apply(state, { type: 'read', version, at }).events[0];
    expect(readAt(1, now)).toMatchObject({ type: 'readCompleted' });
    expect(readAt(1, now + 8 * DAY)).toMatchObject({ code: 'BEYOND_RETENTION' });
    expect(readAt(3, now + 8 * DAY)).toMatchObject({ type: 'readCompleted' });
  });

  it('is allowed exactly at the retention period', () => {
    const { state } = table({ blockTimeTravelPastRetention: true }, load(10), load(10));
    const versionOneAt = tableFacts(state).commits[1]?.timestamp ?? 0;
    expect(apply(state, { type: 'read', version: 1, at: versionOneAt + 7 * DAY }).events[0]).toMatchObject({ type: 'readCompleted' });
    expect(apply(state, { type: 'read', version: 1, at: versionOneAt + 7 * DAY + 1 }).events[0]).toMatchObject({ code: 'BEYOND_RETENTION' });
  });
});
