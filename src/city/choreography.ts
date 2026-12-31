import type { EngineEvent } from '../engine/types';

// Pure: engine events in, a short plan of animation steps out. `frameAt` then says how the
// town differs from its final state at any moment. After the last step there is no
// difference, so the end is the same with and without animation.

export const MAX_DURATION_MS = 4_000;

export type AnimationStep =
  /** Files reach the land. They are dark until the commit. */
  | { readonly kind: 'arrive'; readonly paths: readonly string[]; readonly isCrane: boolean }
  /** A post drops in. Then all its buildings change at the same moment. */
  | { readonly kind: 'commit'; readonly version: number; readonly lit: readonly string[]; readonly dark: readonly string[] }
  /** The courier walks the log, then stops at every file it must open. */
  | { readonly kind: 'query'; readonly from: number; readonly to: number; readonly stops: readonly string[] }
  /** A barge takes files away. */
  | { readonly kind: 'clear'; readonly paths: readonly string[] };

export type TimedStep = AnimationStep & { readonly start: number; readonly end: number };
export type Plan = { readonly steps: readonly TimedStep[]; readonly duration: number };

/** Every engine event is listed, so a new one cannot be forgotten. */
export const EVENT_HANDLING: Readonly<Record<EngineEvent['type'], 'animated' | 'ignored'>> = {
  fileWritten: 'animated',
  committed: 'animated',
  readCompleted: 'animated',
  vacuumed: 'animated',
  // The pavilion appears with its post.
  checkpointWritten: 'ignored',
  // Numbers about a commit that is already animated.
  optimized: 'ignored',
  rowsChanged: 'ignored',
  // Nothing in the town changes.
  nothingToOptimize: 'ignored',
  nothingToChange: 'ignored',
  writeSkipped: 'ignored',
  writeStarted: 'ignored',
  error: 'ignored',
  // The buildings switch to scaffolding. The status line explains why.
  writeCrashed: 'ignored',
  conflict: 'ignored',
};

const ARRIVE_MS = 700;
const CRANE_MS = 1_600;
const COMMIT_MS = 900;
const WALK_MS = 700;
const STOP_MS = 120;
const CLEAR_MS = 1_500;

function without(paths: readonly string[], others: readonly string[]): string[] {
  const excluded = new Set(others);
  return paths.filter((path) => !excluded.has(path));
}

export function choreograph(events: readonly EngineEvent[]): Plan {
  const steps: { step: AnimationStep; ms: number }[] = [];
  let arriving: string[] = [];
  const flush = (isCrane: boolean) => {
    if (arriving.length === 0) return;
    steps.push({ step: { kind: 'arrive', paths: arriving, isCrane }, ms: isCrane ? CRANE_MS : ARRIVE_MS });
    arriving = [];
  };

  for (const event of events) {
    switch (event.type) {
      case 'fileWritten':
        arriving.push(event.file.path);
        break;
      case 'committed':
        flush(event.operation === 'OPTIMIZE' || event.operation === 'REORG');
        steps.push({
          // A new deletion vector removes and adds the same path. That building stays lit.
          step: {
            kind: 'commit',
            version: event.version,
            lit: without(event.addedPaths, event.removedPaths),
            dark: without(event.removedPaths, event.addedPaths),
          },
          ms: COMMIT_MS,
        });
        break;
      case 'readCompleted':
        flush(false);
        steps.push({
          step: { kind: 'query', from: event.checkpointVersion ?? 0, to: event.version, stops: event.scannedPaths },
          ms: WALK_MS + Math.min(event.scannedPaths.length * STOP_MS, 2_500),
        });
        break;
      case 'vacuumed':
        flush(false);
        if (!event.dryRun && event.paths.length > 0) steps.push({ step: { kind: 'clear', paths: event.paths }, ms: CLEAR_MS });
        break;
      default:
        break;
    }
  }
  flush(false);

  const total = steps.reduce((sum, { ms }) => sum + ms, 0);
  const scale = Math.min(1, MAX_DURATION_MS / Math.max(1, total));
  let clock = 0;
  const timed = steps.map(({ step, ms }): TimedStep => {
    const start = clock;
    clock += ms * scale;
    return { ...step, start, end: clock };
  });
  return { steps: timed, duration: clock };
}

export type Courier =
  | { readonly leg: 'pier'; readonly from: number; readonly to: number; readonly progress: number }
  | { readonly leg: 'town'; readonly stops: readonly string[]; readonly position: number };

export type Frame = {
  /** Not there yet. */
  readonly hidden: ReadonlySet<string>;
  /** Rising, from 0 to 1. */
  readonly growth: ReadonlyMap<string, number>;
  /** Files a crane is working on. */
  readonly crane: readonly string[];
  /** In the log at the end, but the commit has not landed yet. */
  readonly notLitYet: ReadonlySet<string>;
  /** Still in use until the commit lands. */
  readonly stillLit: ReadonlySet<string>;
  /** Deleted at the end, but still standing. */
  readonly standing: ReadonlySet<string>;
  /** Posts above this version are not there yet. */
  readonly lastPost: number;
  readonly fallingPost: { readonly version: number; readonly progress: number } | null;
  readonly courier: Courier | null;
  readonly barge: { readonly paths: readonly string[]; readonly progress: number } | null;
  /** The query marks are complete. */
  readonly showMarks: boolean;
};

export const FINAL_FRAME: Frame = {
  hidden: new Set(),
  growth: new Map(),
  crane: [],
  notLitYet: new Set(),
  stillLit: new Set(),
  standing: new Set(),
  lastPost: Infinity,
  fallingPost: null,
  courier: null,
  barge: null,
  showMarks: true,
};

/** The post lands at this share of a commit step. The lights change at that moment. */
const LANDING = 0.6;
const PIER_SHARE = 0.35;

export function frameAt(plan: Plan, ms: number): Frame {
  if (ms >= plan.duration) return FINAL_FRAME;
  const hidden = new Set<string>();
  const growth = new Map<string, number>();
  const notLitYet = new Set<string>();
  const stillLit = new Set<string>();
  const standing = new Set<string>();
  let crane: readonly string[] = [];
  let lastPost = Infinity;
  let fallingPost: Frame['fallingPost'] = null;
  let courier: Courier | null = null;
  let barge: Frame['barge'] = null;
  let showMarks = true;

  for (const step of plan.steps) {
    if (ms >= step.end) continue;
    const progress = Math.max(0, (ms - step.start) / (step.end - step.start));
    const isRunning = ms >= step.start;
    switch (step.kind) {
      case 'arrive':
        for (const path of step.paths) {
          if (isRunning) growth.set(path, progress);
          else hidden.add(path);
        }
        if (isRunning && step.isCrane) crane = step.paths;
        break;
      case 'commit':
        if (!isRunning || progress < LANDING) {
          for (const path of step.lit) notLitYet.add(path);
          for (const path of step.dark) stillLit.add(path);
        }
        if (isRunning) fallingPost = { version: step.version, progress: Math.min(1, progress / LANDING) };
        else lastPost = Math.min(lastPost, step.version - 1);
        break;
      case 'query':
        showMarks = false;
        if (!isRunning) break;
        courier =
          progress < PIER_SHARE || step.stops.length === 0
            ? { leg: 'pier', from: step.from, to: step.to, progress: Math.min(1, progress / PIER_SHARE) }
            : { leg: 'town', stops: step.stops, position: ((progress - PIER_SHARE) / (1 - PIER_SHARE)) * (step.stops.length - 1) };
        break;
      case 'clear': {
        const taken = isRunning ? Math.floor(progress * step.paths.length) : 0;
        for (const path of step.paths.slice(taken)) standing.add(path);
        if (isRunning) barge = { paths: step.paths, progress };
        break;
      }
    }
  }
  return { hidden, growth, crane, notLitYet, stillLit, standing, lastPost, fallingPost, courier, barge, showMarks };
}
