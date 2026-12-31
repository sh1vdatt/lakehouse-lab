import { describe, expect, it } from 'vitest';
import { advise, targetFileSize } from '../src/engine/advice';
import type { AdvisorInput, Platform, QueryPattern, WritePattern } from '../src/engine/advice';

const GB = 1024 ** 3;
const base: AdvisorInput = { platform: 'oss', tableBytes: 100 * GB, fileCount: 20_000, writePattern: 'frequent', queryPattern: 'everything', historyDays: 7 };
const topic = (input: Partial<AdvisorInput>, name: string) => advise({ ...base, ...input }).find((item) => item.topic === name);

describe('target file size', () => {
  it.each<[Platform, number, number]>([
    ['oss', 1, 1024],
    ['fabric', 5, 128],
    ['fabric', 20 * 1024, 1024],
    ['databricksManaged', 1024, 256],
    ['databricksExternal', 20 * 1024, 1024],
  ])('%s with %i GB: %i MB', (platform, gb, mb) => {
    expect(targetFileSize(platform, gb * GB) / 1024 ** 2).toBe(mb);
  });

  it('is close to the table on the Databricks page', () => {
    expect(targetFileSize('databricksManaged', 5 * 1024 * GB) / 1024 ** 2).toBeCloseTo(512, -1);
    expect(targetFileSize('databricksManaged', 7 * 1024 * GB) / 1024 ** 2).toBeCloseTo(716, -1);
  });
});

describe('advice', () => {
  it('suggests OPTIMIZE for small files, and not for files that are fine', () => {
    expect(topic({}, 'OPTIMIZE')?.advice).toContain('Run OPTIMIZE now');
    expect(topic({ fileCount: 110 }, 'OPTIMIZE')?.advice).toContain('Not needed');
  });

  it('leaves maintenance of managed Databricks tables to the platform', () => {
    expect(topic({ platform: 'databricksManaged' }, 'OPTIMIZE')?.advice).toContain('predictive optimization');
    expect(topic({ platform: 'databricksManaged' }, 'VACUUM')).toBeUndefined();
    expect(topic({ platform: 'databricksExternal' }, 'VACUUM')).toBeDefined();
  });

  it('sorts only when there are files to skip, with the method the platform recommends', () => {
    expect(topic({ queryPattern: 'oneFilter' }, 'Layout')?.advice).toContain('Z-order');
    expect(topic({ queryPattern: 'oneFilter', platform: 'databricksManaged' }, 'Layout')?.advice).toContain('liquid clustering');
    expect(topic({ queryPattern: 'oneFilter', tableBytes: GB, fileCount: 9 }, 'Layout')?.advice).toContain('Do not');
    expect(topic({}, 'Layout')).toBeUndefined();
  });

  it('raises retention for longer history, never lowers it, and mentions the log after 30 days', () => {
    expect(topic({ historyDays: 1 }, 'Retention')?.advice).toContain('Keep the default');
    expect(topic({ historyDays: 14 }, 'Retention')?.advice).toBe('Set delta.deletedFileRetentionDuration to 14 days.');
    expect(topic({ historyDays: 90 }, 'Retention')?.advice).toContain('logRetentionDuration');
  });

  it('gives every answer a reason, a cost, a platform and a link, and no simulated times', () => {
    const platforms: Platform[] = ['oss', 'fabric', 'databricksManaged', 'databricksExternal'];
    const writes: WritePattern[] = ['daily', 'frequent', 'upserts'];
    const queries: QueryPattern[] = ['everything', 'oneFilter', 'twoFilters'];
    for (const platform of platforms) for (const writePattern of writes) for (const queryPattern of queries) for (const fileCount of [1, 50_000]) {
      for (const item of advise({ ...base, platform, writePattern, queryPattern, fileCount })) {
        expect(item.reason && item.cost && item.platform).toBeTruthy();
        expect(item.link).toMatch(/^https:\/\//);
        expect(JSON.stringify(item)).not.toMatch(/NaN|Infinity|\bms\b/);
      }
    }
  });
});
