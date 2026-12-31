import { describe, expect, it } from 'vitest';
import { createRandom } from '../src/engine/random';
import { canSkip } from '../src/engine/skipping';
import type { AddFile } from '../src/engine/types';
import { load, loads, query, table } from './helpers';

const file = (min: unknown, max: unknown, column = 'amount'): AddFile => ({
  path: 'a',
  partitionValues: {},
  size: 1,
  modificationTime: 0,
  dataChange: true,
  stats: JSON.stringify({ numRecords: 2, minValues: { [column]: min }, maxValues: { [column]: max }, nullCount: {} }),
});
const between = (min: number | string, max: number | string) => ({ column: 'amount', min, max });

describe('data skipping', () => {
  it.each([
    [between(1, 9), true],
    [between(1, 10), false],
    [between(20, 30), false],
    [between(21, 30), true],
    [between(12, 13), false],
    [between(1, 99), false],
  ])('file 10 to 20 with %o: skipped is %s', (filter, expected) => {
    expect(canSkip(file(10, 20), filter)).toBe(expected);
  });

  it('never skips without proof', () => {
    const { stats: _stats, ...noStats } = file(10, 20);
    expect(canSkip(noStats, between(50, 60))).toBe(false);
    expect(canSkip(file(10, 20, 'other'), between(50, 60))).toBe(false);
    expect(canSkip(file('10', '20'), between(50, 60))).toBe(false);
    expect(canSkip({ ...file(1, 2), stats: 'not json' }, between(50, 60))).toBe(false);
    // Above 2^53 JavaScript may have rounded the number.
    expect(canSkip(file(2 ** 60, 2 ** 61), between(1, 2))).toBe(false);
  });

  it('compares text with text', () => {
    expect(canSkip(file('2026-01-01', '2026-01-31'), between('2026-02-01', '2026-02-02'))).toBe(true);
    expect(canSkip(file('2026-01-01', '2026-01-31'), between('2026-01-31', '2026-02-02'))).toBe(false);
  });

  it('never skips a file that holds a match', () => {
    const random = createRandom(7);
    for (let round = 0; round < 2_000; round++) {
      const values = Array.from({ length: random.int(1, 6) }, () => random.int(0, 40));
      const min = random.int(0, 40);
      const max = random.int(min, 40);
      if (values.some((value) => value >= min && value <= max)) {
        expect(canSkip(file(Math.min(...values), Math.max(...values)), between(min, max))).toBe(false);
      }
    }
  });

  it('counts scanned and skipped files, and keeps the row count of the table', () => {
    const { state } = table({}, ...loads(4, 100), load(100));
    const read = query(state, { filter: { column: 'order_id', min: 100, max: 101 } });
    expect(read).toMatchObject({ filesScanned: 2, filesSkipped: 3, rows: 500 });
    expect(read.cost.openMs).toBe(100);
  });
});
