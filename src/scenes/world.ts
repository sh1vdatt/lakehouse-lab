import { apply, createInitialState } from '../engine/apply';
import type { Action, EngineEvent, ReadCompleted, TableSettings, TableState } from '../engine/types';

// What a scene works on: one or two tables, each with its own clock.
// Everything here is pure, so the same steps always give the same screen.

const SEED = 42;
const START_TIME = Date.UTC(2026, 0, 1);
const STEP_MS = 60_000;

type WithoutTime<T> = T extends unknown ? Omit<T, 'at'> : never;
export type Step = WithoutTime<Action>;

export type TableWorld = {
  readonly id: string;
  readonly label: string;
  readonly state: TableState;
  /** Simulated time of the next action. */
  readonly now: number;
  /** The last query. */
  readonly read: ReadCompleted | null;
  readonly error: string | null;
  /** What the last batch of actions did, for the status line. */
  readonly events: readonly EngineEvent[];
};

export type World = { readonly tables: readonly TableWorld[] };

export function newTable(id: string, label: string, settings: Partial<TableSettings> = {}): TableWorld {
  const empty: TableWorld = {
    id,
    label,
    state: createInitialState(SEED, settings),
    now: START_TIME,
    read: null,
    error: null,
    events: [],
  };
  return { ...act(empty, { type: 'createTable', name: 'orders' }), events: [] };
}

/** Runs steps one simulated minute apart. */
export function act(table: TableWorld, ...steps: readonly Step[]): TableWorld {
  let { state, now, read, error } = table;
  const events: EngineEvent[] = [];
  for (const step of steps) {
    const result = apply(state, { ...step, at: now } as Action);
    now += STEP_MS;
    error = null;
    state = result.state;
    for (const event of result.events) {
      events.push(event);
      if (event.type === 'error') error = event.message;
      if (event.type === 'readCompleted') read = event;
    }
  }
  return { ...table, state, now, read, error, events };
}

export function runQuery(table: TableWorld): TableWorld {
  return act(table, { type: 'read' });
}

export function mapTables(world: World, change: (table: TableWorld) => TableWorld): World {
  return { tables: world.tables.map((table) => change(table)) };
}

export function tableAt(world: World, index = 0): TableWorld {
  const table = world.tables[index];
  if (table === undefined) throw new Error(`This scene has no table ${index}`);
  return table;
}
