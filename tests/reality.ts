// Compares the engine with real Delta. tools/reality-check/run.sh ran the steps of cases.json
// on open-source Delta 4.1.0 and saved what happened in fixtures/spark. Here the engine runs
// the same steps at the same times. File sizes and query times are not compared.

import { apply, createInitialState } from '../src/engine/apply';
import { commitToText, commitFileName, commitTime, statsOf } from '../src/engine/log';
import type { Action, AddFile, Commit, EngineEvent, LogAction, TableSettings, TableState, WriteInput } from '../src/engine/types';
import { importLog } from '../src/import/importLog';
import type { LogSource } from '../src/import/types';
import plan from '../tools/reality-check/cases.json';

type Untimed<T> = T extends unknown ? Omit<T, 'at'> : never;
type PlanStep =
  | (Untimed<Action> & { readonly times?: number })
  | { readonly type: 'wait'; readonly ms: number; readonly times?: number }
  | { readonly type: 'set'; readonly settings: Partial<TableSettings>; readonly times?: number };

type PlanCase = {
  readonly name: string;
  readonly title: string;
  readonly settings?: Partial<TableSettings>;
  /** The result depends on file sizes, so OPTIMIZE is only compared on the real table. */
  readonly sizesMatter?: boolean;
  readonly steps: readonly PlanStep[];
};

/** What spark_side.py saved for one step. */
type RealStep = {
  readonly type: string;
  readonly startedAt: number;
  readonly finishedAt: number;
  readonly versions?: readonly number[];
  readonly newFiles?: readonly string[];
  readonly goneFiles?: readonly string[];
  readonly listed?: readonly string[];
  readonly filesRead?: readonly string[];
  readonly rows?: number;
  readonly countOnly?: number;
  readonly error?: RealError;
};
type RealError = { readonly class: string; readonly condition: string | null };
type RealCase = {
  readonly name: string;
  readonly steps: readonly RealStep[];
  readonly checkpoints: readonly number[];
  /** Rows in each file that no commit mentions. Null for a deletion vector file. */
  readonly unused: readonly (number | null)[];
  readonly commits: readonly (readonly LogAction[])[];
};
type RealRace = {
  readonly first: string;
  readonly second: string;
  readonly errors: readonly (RealError | null)[];
  readonly version: number;
  readonly unused: readonly (number | null)[];
};

export const TOPICS = {
  versions: 'New versions',
  actions: 'Files added and removed by each commit',
  dataChange: 'The `dataChange` flag',
  details: 'Other facts in a commit: protocol, operation, parameters, blind append, `txn`',
  checkpoints: 'Which versions get a checkpoint',
  reads: 'Files and rows a query reads, or the reason it fails',
  skipping: 'Files a filter skips, on the real table',
  optimize: 'Files OPTIMIZE picks and groups, on the real table',
  vacuum: 'Files VACUUM deletes',
  races: 'Which of two writers fails, and with which error',
  storage: 'How many files each write puts in storage',
  unused: 'Files left in storage that no commit mentions',
} as const;
type Topic = keyof typeof TOPICS;

type Check = {
  readonly topic: Topic;
  readonly where: string;
  readonly ours: string;
  readonly real: string;
};

/** Differences we know, accept and explain. Anything else fails the test. */
export const KNOWN_DIFFERENCES: readonly {
  readonly title: string;
  readonly why: string;
  readonly matches: (check: Check) => boolean;
}[] = [
  {
    title: 'VACUUM adds two commits without files to the real log: `VACUUM START` and `VACUUM END`.',
    why: 'They change no files and no rows. Delta writes them on local disks, Azure, Google Cloud and HDFS, but not on S3 unless a setting is on. The app leaves them out, to keep the log about data.',
    matches: ({ topic, where, ours, real }) => topic === 'versions' && where.endsWith('(vacuum)') && ours === '0' && real === '2',
  },
  {
    title: 'A DELETE that empties a whole file leaves one small unused file in storage.',
    why: 'Spark writes its result before Delta sees that no row is left. That gives an empty Parquet file, or a deletion vector file. No commit mentions it, readers never see it, and VACUUM deletes it later.',
    matches: ({ topic, where, ours, real }) => {
      if (topic === 'vacuum') return `${ours}; unused file` === real;
      if (topic === 'storage') return where.endsWith('(delete)') && ours === '0' && real === '1';
      if (topic !== 'unused') return false;
      const emptied = where.startsWith('races') ? (where.match(/deleteFile/g)?.length ?? 0) : 1;
      return Number(real) - Number(ours) === emptied;
    },
  },
];

export const isKnown = (check: Check) => KNOWN_DIFFERENCES.some(({ matches }) => matches(check));

export const cases = plan.cases as unknown as readonly PlanCase[];
export const races = plan.races as unknown as {
  readonly base: readonly PlanStep[];
  readonly writes: Readonly<Record<string, WriteInput>>;
};

const fixtures = import.meta.glob<unknown>('./fixtures/spark/*.json', { eager: true, import: 'default' });
export const saved = <T>(name: string) => fixtures[`./fixtures/spark/${name}.json`] as T;
export const savedCase = (name: string) => saved<RealCase>(name);

const expand = <T extends { readonly times?: number }>(steps: readonly T[]): T[] =>
  steps.flatMap(({ times = 1, ...step }) => Array.from({ length: times }, () => step as T));

const list = (items: readonly string[]) => (items.length === 0 ? 'none' : [...items].sort().join('; '));

// Paths are random, so a file is named after the orders in it.

function nameFiles(log: readonly Commit[]): (path: string) => string {
  const names = new Map<string, string>();
  for (const { actions } of log) {
    for (const action of actions) {
      if ('add' in action && !names.has(action.add.path)) names.set(action.add.path, orders(action.add));
    }
  }
  return (path) => names.get(path) ?? (path.endsWith('.bin') ? 'deletion vector' : 'unused file');
}

function orders(file: AddFile): string {
  const stats = statsOf(file);
  return `orders ${stats?.minValues['order_id']}-${stats?.maxValues['order_id']}`;
}

function describeAdd(file: AddFile): string {
  const stats = statsOf(file);
  const deleted = file.deletionVector ? `, ${file.deletionVector.cardinality} deleted by a vector` : '';
  return `${orders(file)} (${stats?.numRecords} rows${deleted}${stats?.tightBounds === false ? ', wide bounds' : ''})`;
}

const addsIn = ({ actions }: Commit) => actions.flatMap((action) => ('add' in action ? [action.add] : []));
const removesIn = ({ actions }: Commit) => actions.flatMap((action) => ('remove' in action ? [action.remove] : []));

/** The text of a predicate and of table properties is not compared, only that they are there. */
function describeDetails({ actions }: Commit): string {
  const facts = actions.flatMap((action) => {
    if ('protocol' in action) {
      const { minReaderVersion, minWriterVersion, readerFeatures = [], writerFeatures = [] } = action.protocol;
      return [`protocol ${minReaderVersion}/${minWriterVersion} reader [${[...readerFeatures].sort()}] writer [${[...writerFeatures].sort()}]`];
    }
    if ('txn' in action) return [`txn ${action.txn.appId} ${action.txn.version}`];
    if ('metaData' in action) return ['metaData'];
    if (!('commitInfo' in action)) return [];
    const { operation, operationParameters, isBlindAppend } = action.commitInfo;
    const isText = (key: string) => (key === 'predicate' && operationParameters[key] !== '[]') || key === 'properties';
    const parameters = Object.entries(operationParameters).map(([key, value]) => `${key}=${isText(key) ? '...' : JSON.stringify(value)}`);
    return [`${operation} (${parameters.sort().join(', ')})`, `blind append: ${isBlindAppend}`];
  });
  return facts.sort().join('; ');
}

const toCommits = (real: RealCase): Commit[] =>
  real.commits.map((actions, version) => ({ version, fileName: commitFileName(version), actions }));

const failures: Readonly<Record<string, string>> = {
  DELTA_UNSUPPORTED_TIME_TRAVEL_BEYOND_DELETED_FILE_RETENTION_DURATION: 'fails: older than the retention period',
  BEYOND_RETENTION: 'fails: older than the retention period',
  'FAILED_READ_FILE.FILE_NOT_EXIST': 'fails: a file is gone',
  FILES_MISSING: 'fails: a file is gone',
};

function describeEngineRead(events: readonly EngineEvent[], name: (path: string) => string): string {
  const [event] = events;
  if (event?.type === 'error') return failures[event.code] ?? event.code;
  if (event?.type !== 'readCompleted') return 'no result';
  return `${event.rows} rows from ${list(event.scannedPaths.map(name))}`;
}

function describeRealRead(step: RealStep, name: (path: string) => string): string {
  if (step.error) return failures[step.error.condition ?? ''] ?? step.error.class;
  return `${step.rows} rows from ${list((step.filesRead ?? []).map(name))}`;
}

/** Part 1: both start with nothing and run the same steps. */
function compareSteps({ name, settings = {}, steps, sizesMatter = false }: PlanCase, real: RealCase): Check[] {
  const checks: Check[] = [];
  const realLog = toCommits(real);
  const realName = nameFiles(realLog);
  let where = `${name}, version 0`;
  const check = (topic: Topic, ours: string, theirs: string) => checks.push({ topic, where, ours, real: theirs });

  const compareCommits = (ours: readonly Commit[], theirs: readonly Commit[], state: TableState) => {
    const ourName = nameFiles(state.log);
    check('versions', String(ours.length), String(theirs.length));
    ours.forEach((commit, index) => {
      const other = theirs[index];
      if (other === undefined) return;
      const describe = (entry: Commit, nameOf: (path: string) => string) =>
        `adds ${list(addsIn(entry).map(describeAdd))} | removes ${list(removesIn(entry).map(({ path, deletionVector }) => `${nameOf(path)}${deletionVector ? ' with a vector' : ''}`))}`;
      check('actions', describe(commit, ourName), describe(other, realName));
      const flags = (entry: Commit) => list([...new Set([...addsIn(entry), ...removesIn(entry)].map(({ dataChange }) => String(dataChange)))]);
      check('dataChange', flags(commit), flags(other));
      check('details', describeDetails(commit), describeDetails(other));
    });
  };

  const [created] = realLog;
  if (created === undefined) throw new Error(`${name} has no commits`);
  let state = apply(createInitialState(1, settings), { type: 'createTable', name: 'orders', at: commitTime(created) }).state;
  compareCommits(state.log, [created], state);

  for (const [index, step] of expand(steps).entries()) {
    const seen = real.steps[index];
    if (seen?.type !== step.type) throw new Error(`${name}: the saved run does not fit cases.json. Run tools/reality-check/run.sh again.`);
    if (step.type === 'wait') continue;
    if (step.type === 'set') {
      state = { ...state, settings: { ...state.settings, ...step.settings } };
      continue;
    }
    where = `${name}, step ${index + 1} (${step.type})`;
    const before = state;
    const result = apply(before, { ...step, at: step.type === 'vacuum' ? seen.startedAt : seen.finishedAt } as Action);
    state = result.state;

    if (step.type === 'read') {
      if (step.filter === undefined && !sizesMatter) {
        check('reads', describeEngineRead(result.events, nameFiles(state.log)), describeRealRead(seen, realName));
      }
    } else if (step.type === 'vacuum') {
      const event = result.events.find((entry) => entry.type === 'vacuumed');
      const deleted = step.dryRun ? (seen.listed ?? []) : (seen.goneFiles ?? []);
      check('vacuum', list((event?.paths ?? []).map(nameFiles(state.log))), list(deleted.map(realName)));
      check('versions', '0', String(seen.versions?.length ?? 0));
    } else if (!(sizesMatter && step.type === 'optimize')) {
      check('storage', String(state.disk.length - before.disk.length), String(seen.newFiles?.length ?? 0));
      compareCommits(state.log.slice(before.log.length), (seen.versions ?? []).flatMap((version) => realLog[version] ?? []), state);
    }
  }

  where = name;
  if (!sizesMatter) check('checkpoints', state.checkpoints.join(', ') || 'none', real.checkpoints.join(', ') || 'none');
  check('unused', String(unusedFiles(state)), String(real.unused.length));
  return checks;
}

/** Files in storage that no commit mentions. */
function unusedFiles(state: TableState): number {
  const text = state.log.map(commitToText).join('\n');
  // A vector file is named after the id that its commit mentions.
  return state.disk.filter(({ path }) => !text.includes(path.replace(/^deletion_vector_|\.bin$/g, ''))).length;
}

export function sourceOf(files: Readonly<Record<string, string | Uint8Array>>): LogSource {
  const bytes = (content: string | Uint8Array) => (typeof content === 'string' ? new TextEncoder().encode(content) : content);
  return {
    platform: 'oss',
    list: () => Promise.resolve(Object.entries(files).map(([name, content]) => ({ name, size: bytes(content).byteLength }))),
    read: (name) => Promise.resolve(bytes(files[name] ?? '').slice().buffer),
  };
}

const openReal = (log: readonly Commit[]) => importLog(sourceOf(Object.fromEntries(log.map((commit) => [commit.fileName, commitToText(commit)]))));

/** Part 2: the app opens the real log, so sizes and statistics are the real ones. */
async function compareOnRealTable({ name, settings = {}, steps }: PlanCase, real: RealCase): Promise<Check[]> {
  const checks: Check[] = [];
  const realLog = toCommits(real);
  const realName = nameFiles(realLog);
  let versions = 1;
  let current = settings;
  for (const [index, step] of expand(steps).entries()) {
    const seen = real.steps[index];
    if (seen === undefined) continue;
    if (step.type === 'set') current = { ...current, ...step.settings };
    const where = `${name}, step ${index + 1} (${step.type})`;
    const open = async () => {
      const state = await openReal(realLog.slice(0, versions));
      return { ...state, settings: { ...state.settings, ...current } };
    };
    if (step.type === 'read' && seen.error === undefined) {
      const [event] = apply(await open(), { ...step, at: seen.startedAt }).events;
      const scanned = event?.type === 'readCompleted' ? event.scannedPaths : [];
      const rows = event?.type === 'readCompleted' && step.filter === undefined ? `${event.rows} rows from ` : '';
      const realRows = step.filter === undefined ? `${seen.rows} rows from ` : '';
      checks.push({ topic: step.filter ? 'skipping' : 'reads', where: `${where}, real log opened in the app`, ours: rows + list(scanned), real: realRows + list(seen.filesRead ?? []) });
    }
    if (step.type === 'optimize') {
      const before = await open();
      const { state } = apply(before, { ...step, at: seen.finishedAt });
      const ours = state.log.slice(before.log.length);
      const theirs = (seen.versions ?? []).flatMap((version) => realLog[version] ?? []);
      const describe = (commits: readonly Commit[]) => {
        const adds = commits.flatMap(addsIn);
        // Z-order splits the rows by sampling, so only the number of files can be equal.
        const rows = adds.map((file) => statsOf(file)?.numRecords ?? 0);
        const written = step.zOrderBy ? `${adds.length} files` : list(rows.map((count) => `${count} rows`));
        return `rewrites ${list(commits.flatMap(removesIn).map(({ path }) => `${realName(path)} ${path}`))} into ${written}`;
      };
      checks.push({ topic: 'optimize', where, ours: describe(ours), real: describe(theirs) });
    }
    versions += seen.versions?.length ?? 0;
  }
  return checks;
}

/** Part 3: two writers start from the same version, and commit one after the other. */
function runRace(first: string, second: string, settings: Partial<TableSettings>) {
  let at = 0;
  const run = (from: TableState, action: Untimed<Action>) => apply(from, { ...action, at: ++at } as Action);
  let state = run(createInitialState(1, settings), { type: 'createTable', name: 'orders' }).state;
  for (const step of expand(races.base)) state = run(state, step as Untimed<Action>).state;
  for (const [id, name] of [['first', first], ['second', second]] as const) {
    const write = races.writes[name];
    if (write === undefined) throw new Error(`Unknown write: ${name}`);
    state = run(state, { type: 'beginWrite', id, write }).state;
  }
  const outcomes = ['first', 'second'].map((id) => {
    const result = run(state, { type: 'commitWrite', id });
    state = result.state;
    const conflict = result.events.find((event) => event.type === 'conflict');
    return conflict ? conflict.name : 'commits';
  });
  return { outcomes, unused: unusedFiles(state) };
}

function compareRaces(): Check[] {
  const real = saved<Record<'plain' | 'vectors', readonly RealRace[]>>('races');
  return (['plain', 'vectors'] as const).flatMap((kind) =>
    real[kind].flatMap(({ first, second, errors, unused }): Check[] => {
      const ours = runRace(first, second, { deletionVectors: kind === 'vectors' });
      const where = `races (${kind === 'vectors' ? 'with' : 'without'} deletion vectors), first ${first}, second ${second}`;
      return [
        { topic: 'races', where, ours: ours.outcomes.join(', '), real: errors.map((error) => error?.class ?? 'commits').join(', ') },
        { topic: 'unused', where, ours: String(ours.unused), real: String(unused.length) },
      ];
    }),
  );
}

export async function compareAll(): Promise<Check[]> {
  const checks: Check[] = [];
  for (const entry of cases) {
    const real = savedCase(entry.name);
    checks.push(...compareSteps(entry, real), ...(await compareOnRealTable(entry, real)));
  }
  return [...checks, ...compareRaces()];
}
