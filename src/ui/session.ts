import { apply, createInitialState } from '../engine/apply';
import type { Action, TableState } from '../engine/types';

// The seed, clock and button presets for one visit. No real time or randomness, so the
// same clicks always give the same table.

const SEED = 42;
const START_TIME = Date.UTC(2026, 0, 1);
const STEP_MS = 60_000;

// Both appends hold the same number of rows, so only the number of files differs.
const PRESETS = {
  addBigFile: { fileCount: 1, rowsPerFile: 1_000_000 },
  addTinyFiles: { fileCount: 20, rowsPerFile: 50_000 },
} as const;

export type SessionAction = keyof typeof PRESETS | 'reset';

export type Session = {
  readonly table: TableState;
  /** Simulated time of the next action, in milliseconds since the Unix epoch. */
  readonly now: number;
  readonly error: string | null;
};

export function startSession(): Session {
  return step(
    { table: createInitialState(SEED), now: START_TIME, error: null },
    { type: 'createTable', at: START_TIME, name: 'orders' },
  );
}

export function sessionReducer(session: Session, action: SessionAction): Session {
  if (action === 'reset') return startSession();
  return step(session, { type: 'append', at: session.now, ...PRESETS[action] });
}

function step(session: Session, action: Action): Session {
  const { state, events } = apply(session.table, action);
  const error = events.find((event) => event.type === 'error');
  return { table: state, now: session.now + STEP_MS, error: error?.message ?? null };
}
