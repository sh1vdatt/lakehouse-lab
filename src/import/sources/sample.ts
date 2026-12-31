import { commitToText } from '../../engine/log';
import { load, loadMany } from '../../scenes/controls';
import { act, advanceDays, newTable } from '../../scenes/world';
import type { LogSource } from '../types';

/** A made-up log, written by the engine and then read back like any other. */
export function sampleSource(): LogSource {
  const loaded = loadMany(newTable('sample', 'sample'), 40, 25_000);
  const optimized = act(advanceDays(loaded, 1), { type: 'optimize' });
  const { log } = act(advanceDays(optimized, 1), ...Array.from({ length: 6 }, () => load(50_000))).state;
  const files = new Map(log.map((commit) => [commit.fileName, new TextEncoder().encode(commitToText(commit))]));
  return {
    platform: 'unknown',
    list: () => Promise.resolve([...files].map(([name, bytes]) => ({ name, size: bytes.byteLength }))),
    read: (name) => Promise.resolve((files.get(name) ?? new Uint8Array()).slice().buffer),
  };
}
