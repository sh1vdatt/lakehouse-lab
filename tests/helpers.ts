import { apply, createInitialState } from '../src/engine/apply';
import type { Action, AddFile, EngineEvent, TableSettings, TableState } from '../src/engine/types';

export const T0 = Date.UTC(2026, 0, 1);
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

type WithoutTime<T> = T extends unknown ? Omit<T, 'at'> : never;
export type Step = WithoutTime<Action>;

/** Runs steps one minute apart, starting with a new table. */
export function table(settings: Partial<TableSettings> = {}, ...steps: Step[]) {
  const start = apply(createInitialState(42, settings), { type: 'createTable', name: 'orders', at: T0 }).state;
  return runFrom(start, T0 + MINUTE, ...steps);
}

export function runFrom(start: TableState, from: number, ...steps: Step[]) {
  let state = start;
  let now = from;
  const events: EngineEvent[] = [];
  for (const step of steps) {
    const result = apply(state, { ...step, at: now } as Action);
    state = result.state;
    events.push(...result.events);
    now += MINUTE;
  }
  return { state, events, now };
}

/** Hand-set size: 20 bytes a row, plus 1,000 bytes a file. */
export const load = (rowsPerFile: number, fileCount = 1): Step => ({
  type: 'append',
  fileCount,
  rowsPerFile,
  bytesPerRow: 20,
  fullRange: true,
});
export const loads = (count: number, rows: number): Step[] => Array.from({ length: count }, () => load(rows));

export function event<T extends EngineEvent['type']>(events: readonly EngineEvent[], type: T) {
  const found = events.findLast((entry) => entry.type === type);
  if (!found) throw new Error(`No ${type} event in ${JSON.stringify(events.slice(-3))}`);
  return found as Extract<EngineEvent, { type: T }>;
}

export function query(state: TableState, options: Omit<Extract<Action, { type: 'read' }>, 'type' | 'at'> = {}, at = T0) {
  return event(apply(state, { type: 'read', at, ...options }).events, 'readCompleted');
}

export const paths = (files: readonly { path: string }[]) => files.map((file) => file.path);

export const addsIn = (state: TableState, version: number): AddFile[] =>
  (state.log[version]?.actions ?? []).flatMap((action) => ('add' in action ? [action.add] : []));
