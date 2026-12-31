import { describe, expect, it } from 'vitest';
import { storageTotals, tableFacts } from '../src/engine/inspect';
import { event, load, query, runFrom, table } from './helpers';

const start = table({}, load(100));
const write = { kind: 'append', fileCount: 3, rowsPerFile: 10 } as const;
const begun = runFrom(start.state, start.now, { type: 'beginWrite', id: 'job', write });

describe('a write before its commit', () => {
  it('is invisible to readers, but takes up space', () => {
    expect(query(begun.state).rows).toBe(100);
    expect(tableFacts(begun.state).files.map((file) => file.state)).toEqual(['active', 'writing', 'writing', 'writing']);
    expect(storageTotals(begun.state).otherBytes).toBeGreaterThan(0);
  });

  it('becomes visible all at once, with the time of the commit', () => {
    const { state, events } = runFrom(begun.state, begun.now, { type: 'commitWrite', id: 'job' });
    expect(event(events, 'committed').addedPaths).toHaveLength(3);
    expect(query(state).rows).toBe(130);
    expect(state.openWrites).toEqual([]);
    expect(tableFacts(state).commits.at(-1)).toMatchObject({ version: 2, timestamp: begun.now });
  });

  it('reports unknown and duplicate writes', () => {
    expect(runFrom(start.state, 0, { type: 'commitWrite', id: 'x' }).events[0]).toMatchObject({ code: 'WRITE_NOT_FOUND' });
    expect(runFrom(begun.state, 0, { type: 'beginWrite', id: 'job', write }).events[0]).toMatchObject({ code: 'WRITE_EXISTS' });
  });
});
