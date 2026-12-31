import { describe, expect, it } from 'vitest';
import { apply } from '../src/engine/apply';
import { commitFileName, commitToText } from '../src/engine/log';
import { importLog } from '../src/import/importLog';
import { RACE_WRITES } from '../src/scenes/controls';
import { compareAll, isKnown, KNOWN_DIFFERENCES, races, savedCase, sourceOf, TOPICS } from './reality';
import { query } from './helpers';

// Real results come from open-source Delta 4.1.0 on Spark 4.1.0. See tools/reality-check.

describe('the engine and open-source Delta', async () => {
  const checks = await compareAll();
  const differences = checks.filter(({ ours, real }) => ours !== real);

  it('agree on everything, except for the known differences', () => {
    expect(differences.filter((check) => !isKnown(check))).toEqual([]);
  });

  it.each(KNOWN_DIFFERENCES.map((known) => [known.title, known] as const))('still differ here: %s', (_title, { matches }) => {
    expect(differences.filter(matches).length).toBeGreaterThan(0);
  });

  it('are compared on every topic', () => {
    expect(new Set(checks.map(({ topic }) => topic))).toEqual(new Set(Object.keys(TOPICS)));
  });
});

describe('the saved run', () => {
  it('has the pairs of writers that scene 7 shows', () => {
    for (const [name, { write }] of Object.entries(RACE_WRITES)) {
      const { bytesPerRow: _size, ...plain } = write as Record<string, unknown>;
      expect(races.writes[name]).toEqual(plain);
    }
  });

  it('caught both clocks of VACUUM', () => {
    const [first, second] = savedCase('vacuum').steps.filter(({ type, goneFiles }) => type === 'vacuum' && goneFiles);
    // Two old orphans. The file that was removed a moment ago and three new orphans had to wait.
    expect([first?.goneFiles?.length, second?.goneFiles?.length]).toEqual([2, 5]);
  });

  it('shows that Delta can still count rows of a version whose files are gone', () => {
    const read = savedCase('vacuum').steps.findLast(({ error }) => error);
    expect(read).toMatchObject({ countOnly: 200, error: { condition: 'FAILED_READ_FILE.FILE_NOT_EXIST' } });
  });
});

describe('a real log with deletion vectors that starts at a checkpoint', () => {
  it('opens with the files and rows that Spark read', async () => {
    const [url] = Object.values(import.meta.glob<string>('./fixtures/spark/vectors.10.checkpoint.parquet', { eager: true, query: '?inline', import: 'default' }));
    const checkpoint = Uint8Array.from(atob(url?.split(',')[1] ?? ''), (character) => character.charCodeAt(0));
    const real = savedCase('vectors');
    const later = real.commits.flatMap((actions, version) => (version > 10 ? [[commitFileName(version), commitToText({ version, fileName: '', actions })]] : []));
    const state = await importLog(sourceOf({ ...Object.fromEntries(later), '00000000000000000010.checkpoint.parquet': checkpoint }));

    const lastRead = real.steps.findLast(({ type }) => type === 'read');
    const read = query(state);
    expect({ rows: read.rows, files: [...read.scannedPaths].sort() }).toEqual({ rows: lastRead?.rows, files: lastRead?.filesRead });
    expect(read).toMatchObject({ checkpointVersion: 10, commitsReplayed: real.commits.length - 11 });
    expect(apply(state, { type: 'read', version: 9, at: 0 }).events[0]).toMatchObject({ code: 'VERSION_NOT_FOUND' });
  });
});
