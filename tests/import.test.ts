import { describe, expect, it } from 'vitest';
import { apply } from '../src/engine/apply';
import { tableFacts } from '../src/engine/inspect';
import { commitFileName, commitToText, replay } from '../src/engine/log';
import { DAY_MS } from '../src/engine/settings';
import { canSkip } from '../src/engine/skipping';
import { importLog } from '../src/import/importLog';
import { LIMITS, parseInterval } from '../src/import/parse';
import { isLogFile } from '../src/import/sources/folder';
import { sampleSource } from '../src/import/sources/sample';
import type { LogSource } from '../src/import/types';
import { load, loads, query, table } from './helpers';

type Files = Record<string, string | Uint8Array>;

function source(files: Files): LogSource {
  const bytes = new Map(Object.entries(files).map(([name, content]) => [name, typeof content === 'string' ? new TextEncoder().encode(content) : content]));
  return {
    platform: 'oss',
    list: () => Promise.resolve([...bytes].map(([name, content]) => ({ name, size: content.byteLength }))),
    read: (name) => Promise.resolve((bytes.get(name) ?? new Uint8Array()).slice().buffer),
  };
}
const lines = (...actions: object[]) => actions.map((action) => JSON.stringify(action)).join('\n');
const protocol = { protocol: { minReaderVersion: 1, minWriterVersion: 2 } };
const metaData = { metaData: { id: 'x', configuration: {} } };
const add = (path: string, extra: object = {}) => ({ add: { path, partitionValues: {}, size: 10, modificationTime: 1, dataChange: true, ...extra } });
const file = commitFileName;
const features = (...readerFeatures: string[]) => ({ protocol: { minReaderVersion: 3, minWriterVersion: 7, readerFeatures, writerFeatures: readerFeatures } });
const pathsAt = async (files: Files, version: number) => replay((await importLog(source(files))).log, version).map((entry) => entry.path);

describe('importing a hand-written log', () => {
  const start = { [file(0)]: lines(protocol, metaData, add('a')) };

  it('ignores checksums, compacted files, staged data and unknown actions or fields', async () => {
    const files = {
      ...start,
      [file(1)]: `${lines({ brandNew: { x: 1 } }, add('b', { surprise: true }))}\n\n`,
      '00000000000000000001.crc': 'rubbish',
      '00000000000000000000.00000000000000000001.compacted.json': 'rubbish',
      _last_checkpoint: 'rubbish',
    };
    expect(await pathsAt(files, 1)).toEqual(['a', 'b']);
  });

  it('names a missing version', async () => {
    await expect(importLog(source({ ...start, [file(2)]: lines(add('c')), [file(3)]: lines(add('d')) }))).rejects.toThrow('Version 1 is missing (00000000000000000001.json)');
  });

  it('stops at a feature it does not know, and names it', async () => {
    await expect(importLog(source({ [file(0)]: lines(features('deletionVectors', 'timeMachine')) }))).rejects.toThrow('timeMachine');
    await expect(importLog(source({ [file(0)]: lines({ protocol: { minReaderVersion: 4 } }) }))).rejects.toThrow('reader version 4');
    await expect(importLog(source({ [file(0)]: lines(features('deletionVectors', 'columnMapping')) }))).resolves.toBeDefined();
  });

  it('explains catalog-managed tables', async () => {
    await expect(importLog(source({ [file(0)]: lines(features('catalogManaged')) }))).rejects.toThrow('managed by a catalog');
  });

  it.each([
    ['00000000000000000005.checkpoint.80a083e8-7026-4e79-81be-64bd76c43a11.json'],
    ['00000000000000000005.checkpoint.0000000001.0000000003.parquet'],
  ])('does not need checkpoint %s when the commits are complete, and says so when they are not', async (name) => {
    expect(await pathsAt({ ...start, [name]: 'x' }, 0)).toEqual(['a']);
    await expect(importLog(source({ [file(5)]: lines(add('f')), [file(6)]: lines(add('g')), [name]: 'x' }))).rejects.toThrow('not supported yet');
  });

  it('reports bad input without quoting it', async () => {
    const secret = 'Jane Example';
    const failure = await importLog(source({ [file(0)]: `{"add": ${secret}` })).catch((error: unknown) => String(error));
    expect(failure).toContain('Version 0, line 1');
    expect(failure).not.toContain('Jane');
    await expect(importLog(source({}))).rejects.toThrow('No Delta log files');
    await expect(importLog(source({ [file(0)]: lines(add('a')) }))).rejects.toThrow('no protocol');
  });

  it('drops user names, predicates and partition values', async () => {
    const info = { commitInfo: { timestamp: 5, operation: 'DELETE', userName: 'jane@example.com', operationParameters: { predicate: "name = 'Jane'" } } };
    const state = await importLog(source({ [file(0)]: lines(info, protocol, metaData, add('a', { partitionValues: { city: 'Janeville' } })) }));
    expect(JSON.stringify(state)).not.toMatch(/jane/i);
    expect(tableFacts(state).commits[0]).toMatchObject({ operation: 'DELETE', timestamp: 5 });
  });

  it('does not skip on numbers JavaScript cannot hold', async () => {
    const stats = '{"numRecords":1,"minValues":{"id":9007199254740993},"maxValues":{"id":9007199254740993}}';
    const state = await importLog(source({ [file(0)]: lines(protocol, add('a', { stats })) }));
    const [entry] = replay(state.log, 0);
    expect(entry && canSkip(entry, { column: 'id', min: 1, max: 2 })).toBe(false);
  });

  it('reads deletion vectors, also ones stored inside the log', async () => {
    const stats = JSON.stringify({ numRecords: 10 });
    const vector = { storageType: 'i', pathOrInlineDv: 'abc', sizeInBytes: 4, cardinality: 3 };
    const state = await importLog(source({ [file(0)]: lines(features('deletionVectors'), add('a', { stats, deletionVector: vector })) }));
    expect(query(state).rows).toBe(7);
  });

  it('refuses a log that is too big', async () => {
    const huge: LogSource = { ...source(start), list: () => Promise.resolve([{ name: file(0), size: LIMITS.bytes + 1 }]) };
    await expect(importLog(huge)).rejects.toThrow('too big');
  });
});

describe('importing a log the engine wrote', () => {
  it('gives the same files, rows and query cost in every version', async () => {
    const { state } = table({ deletionVectors: true }, ...loads(12, 1_000), { type: 'optimize' }, { type: 'delete', filter: { column: 'order_id', min: 3, max: 9 } }, load(10));
    const files: Files = Object.fromEntries(state.log.map((commit) => [commit.fileName, commitToText(commit)]));
    files['00000000000000000010.checkpoint.parquet'] = 'not read, because the commits are complete';
    const imported = await importLog(source(files));
    for (const { version } of state.log) {
      const pick = ({ scannedPaths, rows, bytesRead, cost }: ReturnType<typeof query>) => ({ scannedPaths, rows, bytesRead, cost });
      expect(pick(query(imported, { version }))).toEqual(pick(query(state, { version })));
    }
  });

  it('includes the bundled sample', async () => {
    expect(query(await importLog(sampleSource())).rows).toBe(40 * 25_000 - 5_000 + 6 * 50_000);
  });
});

describe('importing a log written by delta-rs 1.7.0', () => {
  // Loaded through Vite, so the tests need no Node typings.
  const texts = import.meta.glob<string>('./fixtures/delta-rs/*.json', { eager: true, query: '?raw', import: 'default' });
  const parquet = import.meta.glob<string>('./fixtures/delta-rs/*.parquet', { eager: true, query: '?inline', import: 'default' });
  const nameOf = (path: string) => path.split('/').at(-1) ?? '';
  const all: Files = Object.fromEntries([
    ...Object.entries(texts).map(([path, content]) => [nameOf(path), content]),
    ...Object.entries(parquet).map(([path, url]) => [
      nameOf(path),
      Uint8Array.from(atob(url.split(',')[1] ?? ''), (character) => character.charCodeAt(0)),
    ]),
  ]);
  const expected = JSON.parse(texts['./fixtures/delta-rs/expected.json'] ?? '') as {
    version: number;
    byVersion: Record<string, { rows: number; files: string[] }>;
  };
  const check = async (files: Files, versions: number[]) => {
    const state = await importLog(source(files));
    for (const version of versions) {
      const read = query(state, { version });
      expect({ rows: read.rows, files: [...read.scannedPaths].sort() }).toEqual(expected.byVersion[version]);
    }
    return state;
  };

  it('agrees with delta-rs on the files and rows of every version', async () => {
    await check(all, Object.keys(expected.byVersion).map(Number));
  });

  it('agrees when the log starts at the Parquet checkpoint', async () => {
    const cleaned = Object.fromEntries(Object.entries(all).filter(([name]) => !/^0{19}[0-5]\.json$/.test(name)));
    const state = await check(cleaned, [5, 6, 7, 8]);
    expect(state.log[0]?.version).toBe(5);
    expect(query(state)).toMatchObject({ checkpointVersion: 5, commitsReplayed: 3 });
    expect(apply(state, { type: 'read', version: 2, at: 0 }).events[0]).toMatchObject({ code: 'VERSION_NOT_FOUND' });
  });

  it('reports a damaged checkpoint', async () => {
    await expect(importLog(source({ '00000000000000000005.checkpoint.parquet': 'nope' }))).rejects.toThrow('could not be read');
  });
});

describe('choosing files', () => {
  it.each([
    ['_delta_log/00.json', true],
    ['orders/_delta_log/00.json', true],
    ['00.json', true],
    ['orders/part-0.parquet', true],
    ['orders/_delta_log/_staged_commits/00.json', false],
    ['orders/_delta_log/_sidecars/x.parquet', false],
    ['orders/day=1/part-0.parquet', false],
  ])('%s: %s', (path, expected) => {
    expect(isLogFile(path)).toBe(expected);
  });

  it('reads retention periods', () => {
    expect(parseInterval('interval 2 weeks')).toBe(14 * DAY_MS);
    expect(parseInterval('interval 168 hours')).toBe(7 * DAY_MS);
    expect(parseInterval('soon')).toBeUndefined();
    expect(parseInterval(undefined)).toBeUndefined();
  });
});
