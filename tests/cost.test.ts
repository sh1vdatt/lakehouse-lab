import { describe, expect, it } from 'vitest';
import { queryCost } from '../src/engine/cost';
import { load, loads, query, table } from './helpers';

// The worked examples in section 4 of docs/BUILD_PROMPT.md.
const slow = table({}, ...loads(100, 10_000));

describe('query cost', () => {
  it('case A: one load of 1,000,000 rows', () => {
    const read = query(table({}, load(1_000_000)).state);
    expect(read).toMatchObject({ version: 1, filesScanned: 1, bytesRead: 20_001_000, checkpointVersion: null, commitsReplayed: 2 });
    expect(read.cost.totalMs).toBeCloseTo(260.01, 6);
  });

  it('case B: 100 loads of 10,000 rows', () => {
    const read = query(slow.state);
    expect(read).toMatchObject({ version: 100, filesScanned: 100, bytesRead: 20_100_000, checkpointVersion: 100, commitsReplayed: 0, rows: 1_000_000 });
    expect(read.cost).toMatchObject({ logMs: 20, openMs: 5_000 });
    expect(read.cost.totalMs).toBeCloseTo(5_221, 6);
  });

  it('adds up its own parts', () => {
    const cost = queryCost({ usesCheckpoint: true, commitsReplayed: 3, filesScanned: 2, bytesRead: 500_000 });
    expect(cost).toEqual({ logMs: 35, openMs: 100, readMs: 5, totalMs: 140 });
  });
});
