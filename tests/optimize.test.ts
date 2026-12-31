import { describe, expect, it } from 'vitest';
import { storageTotals, tableFacts } from '../src/engine/inspect';
import { statsOf } from '../src/engine/log';
import { addsIn, DAY, event, load, loads, query, runFrom, table } from './helpers';

const slow = table({}, ...loads(100, 10_000));
const done = runFrom(slow.state, slow.now, { type: 'optimize' });

describe('OPTIMIZE (bin-packing)', () => {
  it('replaces the small files in one commit that does not change data', () => {
    const actions = done.state.log[101]?.actions ?? [];
    expect(actions.filter((a) => 'remove' in a)).toHaveLength(100);
    expect(actions.filter((a) => 'add' in a)).toHaveLength(1);
    for (const action of actions) {
      if ('add' in action) expect(action.add.dataChange).toBe(false);
      if ('remove' in action) expect(action.remove).toMatchObject({ dataChange: false, deletionTimestamp: slow.now });
    }
  });

  it('keeps rows, bounds and data bytes', () => {
    const [add] = addsIn(done.state, 101);
    if (!add) throw new Error('No file');
    expect(add.size).toBe(20_001_000);
    expect(statsOf(add)).toMatchObject({
      numRecords: 1_000_000,
      minValues: { order_id: 1, amount: 1 },
      maxValues: { order_id: 1_000_000, amount: 500 },
      nullCount: { order_id: 0 },
    });
  });

  it('doubles storage until VACUUM', () => {
    expect(storageTotals(done.state)).toEqual({ files: 101, bytes: 40_101_000, activeBytes: 20_001_000, otherBytes: 20_100_000 });
    const later = runFrom(done.state, done.now + 8 * DAY, { type: 'vacuum' });
    expect(storageTotals(later.state).bytes).toBe(20_001_000);
  });

  it('does nothing the second time, and makes no commit', () => {
    const again = runFrom(done.state, done.now, { type: 'optimize' });
    expect(again.events).toEqual([{ type: 'nothingToOptimize' }]);
    expect(again.state).toBe(done.state);
  });

  it('leaves big files alone and fills bins up to the target', () => {
    // Files of 201,000 bytes and one of 1,001,000. Three small files fit in a bin.
    const settings = { optimizeMinFileSize: 1_000_000, optimizeTargetFileSize: 700_000 };
    const { state, now } = table(settings, load(50_000), ...loads(7, 10_000));
    const result = runFrom(state, now, { type: 'optimize' });
    // Bins of 3, 3 and 1. The last one has a single file, so it stays.
    expect(event(result.events, 'optimized')).toMatchObject({ filesRemoved: 6, filesAdded: 2 });
    expect(tableFacts(result.state).files.filter((file) => file.state === 'active').map((file) => file.size)).toEqual([
      1_001_000, 201_000, 601_000, 601_000,
    ]);
    expect(query(result.state).rows).toBe(120_000);
  });
});
