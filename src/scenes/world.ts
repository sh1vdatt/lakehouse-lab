import { apply, createInitialState } from '../engine/apply';
import { DAY_MS } from '../engine/settings';
import type { Action, EngineEvent, Filter, ReadCompleted, TableSettings, TableState } from '../engine/types';

// What a scene or free play works on: one or two tables, each with its own clock.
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
  /** The version on screen. Null follows the latest one. */
  readonly viewVersion: number | null;
  readonly read: ReadCompleted | null;
  readonly previousRead: ReadCompleted | null;
  /** The filter of the last query. */
  readonly filter: Filter | null;
  /** The table changed after the last query. */
  readonly isReadStale: boolean;
  readonly error: string | null;
  /** What the last batch of actions did, for the status line and the animation. */
  readonly events: readonly EngineEvent[];
  /** Goes up with every batch, so a view can tell a new one from a redraw. */
  readonly batch: number;
};

export type World = { readonly tables: readonly TableWorld[] };

export function newTable(id: string, label: string, settings: Partial<TableSettings> = {}): TableWorld {
  const empty: TableWorld = {
    id,
    label,
    state: createInitialState(SEED, settings),
    now: START_TIME,
    viewVersion: null,
    read: null,
    previousRead: null,
    filter: null,
    isReadStale: false,
    error: null,
    events: [],
    batch: 0,
  };
  return { ...act(empty, { type: 'createTable', name: 'orders' }), events: [] };
}

/** Runs steps one simulated minute apart. */
export function act(table: TableWorld, ...steps: readonly Step[]): TableWorld {
  let { state, now, viewVersion, read, previousRead, filter, isReadStale, error } = table;
  const events: EngineEvent[] = [];
  for (const step of steps) {
    const result = apply(state, { ...step, at: now } as Action);
    now += STEP_MS;
    error = null;
    if (result.state.log !== state.log) {
      viewVersion = null;
      isReadStale = read !== null;
    }
    state = result.state;
    for (const event of result.events) {
      events.push(event);
      if (event.type === 'error') error = event.message;
      if (event.type === 'readCompleted') {
        previousRead = read;
        read = event;
        isReadStale = false;
        filter = step.type === 'read' ? (step.filter ?? null) : null;
      }
    }
  }
  return { ...table, state, now, viewVersion, read, previousRead, filter, isReadStale, error, events, batch: table.batch + 1 };
}

/** Queries the version on screen. A failed query leaves no result behind. */
export function runQuery(table: TableWorld, filter?: Filter): TableWorld {
  const next = act(table, {
    type: 'read',
    ...(table.viewVersion === null ? {} : { version: table.viewVersion }),
    ...(filter === undefined ? {} : { filter }),
  });
  return next.error === null ? next : { ...next, read: null, previousRead: table.read };
}

export function advanceDays(table: TableWorld, days: number): TableWorld {
  return { ...table, now: table.now + days * DAY_MS, events: [], error: null, batch: table.batch + 1 };
}

export function viewVersion(table: TableWorld, version: number): TableWorld {
  const latest = table.state.log.at(-1)?.version ?? 0;
  return { ...table, viewVersion: version >= latest ? null : version, events: [], error: null, batch: table.batch + 1 };
}

export function setBlockTimeTravel(table: TableWorld, isOn: boolean): TableWorld {
  return { ...table, state: { ...table.state, settings: { ...table.state.settings, blockTimeTravelPastRetention: isOn } } };
}

export function mapTables(world: World, change: (table: TableWorld) => TableWorld): World {
  // Not map(change): map also passes the index, which runQuery would take for a filter.
  return { tables: world.tables.map((table) => change(table)) };
}

export function mapTable(world: World, id: string, change: (table: TableWorld) => TableWorld): World {
  return mapTables(world, (table) => (table.id === id ? change(table) : table));
}

export function tableAt(world: World, index = 0): TableWorld {
  const table = world.tables[index];
  if (table === undefined) throw new Error(`This scene has no table ${index}`);
  return table;
}

export function lastEvent<T extends EngineEvent['type']>(table: TableWorld, type: T) {
  return table.events.findLast((event) => event.type === type) as Extract<EngineEvent, { type: T }> | undefined;
}
