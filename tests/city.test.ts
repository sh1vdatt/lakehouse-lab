import { describe, expect, it } from 'vitest';
import { choreograph, EVENT_HANDLING, FINAL_FRAME, frameAt, MAX_DURATION_MS } from '../src/city/choreography';
import { baysOf, fitView, layoutTown, lookOf, MAX_BUILDINGS, scaleFor, sideOf } from '../src/city/layout';
import { PAINT_COUNT, paintOf } from '../src/city/paint';
import { tableFacts } from '../src/engine/inspect';
import type { TableState } from '../src/engine/types';
import { DAY, load, loads, runFrom, table } from './helpers';

const town = (...states: TableState[]) => layoutTown(states.map((state, index) => ({ id: `t${index}`, label: `t${index}`, facts: tableFacts(state) })));
const plots = (state: TableState) => town(state).districts[0]?.plots ?? [];
const spots = (state: TableState) => new Map(plots(state).map((plot) => [plot.key, [plot.x, plot.z, plot.side]]));

const small = table({}, load(1_000_000), ...loads(100, 10_000));
const optimized = runFrom(small.state, small.now, { type: 'optimize' });
const vacuumed = runFrom(optimized.state, optimized.now + 8 * DAY, { type: 'vacuum' });

describe('town layout', () => {
  it('never moves a building when files are added, optimized or vacuumed', () => {
    const more = runFrom(vacuumed.state, vacuumed.now, load(3_000_000), ...loads(5, 10));
    let before = spots(small.state);
    for (const state of [optimized.state, vacuumed.state, more.state]) {
      const after = spots(state);
      for (const [key, spot] of before) expect(after.get(key)).toEqual(spot);
      before = after;
    }
  });

  it('gives buildings a floor area that follows bytes', () => {
    expect(sideOf(20_000_000) ** 2 / sideOf(200_000) ** 2).toBeCloseTo(100, 6);
    const area = (state: TableState) => plots(state).reduce((total, plot) => total + plot.side ** 2, 0);
    const one = table({}, load(1_000_000)).state;
    const many = table({}, ...loads(100, 10_000)).state;
    expect(area(many) / area(one)).toBeCloseTo(1, 1);
  });

  it('never lets two buildings overlap', () => {
    const all = plots(optimized.state);
    for (const [index, a] of all.entries()) {
      for (const b of all.slice(index + 1)) {
        const reach = (a.side + b.side) / 2;
        expect(Math.abs(a.x - b.x) >= reach || Math.abs(a.z - b.z) >= reach).toBe(true);
      }
    }
  });

  it('keeps two tables apart, and everything inside the bounds', () => {
    const { districts, bounds } = town(small.state, small.state);
    const right = Math.max(...(districts[0]?.plots ?? []).map((plot) => plot.x + plot.side / 2));
    const left = Math.min(...(districts[1]?.plots ?? []).map((plot) => plot.x - plot.side / 2));
    expect(left).toBeGreaterThan(right);
    for (const { plots: all, posts } of districts) {
      for (const spot of [...all, ...posts]) {
        expect(spot.x).toBeGreaterThanOrEqual(bounds.minX);
        expect(spot.x).toBeLessThanOrEqual(bounds.maxX);
        expect(spot.z).toBeGreaterThanOrEqual(bounds.minZ);
        expect(spot.z).toBeLessThanOrEqual(bounds.maxZ);
      }
    }
  });

  it('lets one building stand for several files above the limit', () => {
    const [district] = town(table({}, load(1, MAX_BUILDINGS + 1)).state).districts;
    expect(district?.filesPerBuilding).toBe(2);
    expect(district?.plots.length).toBeLessThanOrEqual(MAX_BUILDINGS);
    expect(district?.plots.reduce((total, plot) => total + plot.files.length, 0)).toBe(MAX_BUILDINGS + 1);
  });

  it('gives every state its own look', () => {
    const looks = (state: TableState, version?: number) =>
      new Set(layoutTown([{ id: 'a', label: 'a', facts: tableFacts(state, version) }]).districts[0]?.plots.map(lookOf));
    expect(looks(small.state)).toEqual(new Set(['lit']));
    expect(looks(optimized.state)).toEqual(new Set(['dark', 'lit']));
    expect(looks(vacuumed.state)).toEqual(new Set(['empty', 'lit']));
    expect(looks(small.state, 0)).toEqual(new Set(['dark']));
    const begun = runFrom(small.state, small.now, { type: 'beginWrite', id: 'a', write: { kind: 'append', fileCount: 1, rowsPerFile: 5 } });
    expect(looks(begun.state)).toEqual(new Set(['lit', 'unfinished']));
    expect(looks(runFrom(begun.state, begun.now, { type: 'crashWrite', id: 'a' }).state)).toEqual(new Set(['lit', 'scaffold']));
  });

  it('marks posts with checkpoints and posts of versions that lost files', () => {
    const posts = town(vacuumed.state).districts[0]?.posts ?? [];
    expect(posts.filter((post) => post.hasCheckpoint)).toHaveLength(10);
    expect(posts.filter((post) => post.isBroken).map((post) => post.version).at(-1)).toBe(101);
  });

  it('scales an imported table so its biggest file is 6 units wide', () => {
    const facts = tableFacts(small.state);
    expect(sideOf(20_001_000, scaleFor(facts))).toBeCloseTo(6, 6);
  });
});

describe('town drawing', () => {
  it('gives a wide building more gables than a small one', () => {
    const [big] = plots(table({}, load(1_000_000)).state);
    const [shed] = plots(table({}, load(10_000)).state);
    if (!big || !shed) throw new Error('No buildings');
    expect(baysOf(shed)).toBe(1);
    expect(baysOf(big)).toBe(6);
  });

  it('uses every paint, and never gives neighbours in a row of four the same one', () => {
    const paints = Array.from({ length: 100 }, (_, index) => paintOf(index));
    expect(new Set(paints).size).toBe(PAINT_COUNT);
    for (const [index, paint] of paints.entries()) expect(paint === paints[index + 1] && paint === paints[index + 2]).toBe(false);
  });

  // Looks from the camera through every corner, the way Three.js does.
  const down = (42 * Math.PI) / 180;
  const turn = (10 * Math.PI) / 180;
  const direction = [Math.sin(turn) * Math.cos(down), Math.sin(down), Math.cos(turn) * Math.cos(down)] as const;
  const slope = Math.tan((32 * Math.PI) / 360);
  const onScreen = (state: TableState, aspect: number, covered: number) => {
    const { bounds } = town(state, state);
    const { target, distance } = fitView(bounds, direction, 32, aspect, covered);
    const [dx, dy, dz] = direction;
    const flat = Math.hypot(dx, dz);
    const places = [bounds.minX, bounds.maxX].flatMap((x) => [bounds.minZ, bounds.maxZ].map((z) => [x - target[0], 0, z - target[2]] as const));
    return places.map(([x, y, z]) => {
      const depth = distance - (x * dx + y * dy + z * dz);
      return {
        across: (x * dz - z * dx) / flat / (depth * slope * aspect),
        along: (-x * dx * dy + y * flat * flat - z * dz * dy) / flat / (depth * slope),
      };
    });
  };
  it.each([[2.2, 0], [1.33, 0.15], [0.6, 0.1]])('fits the whole town on a screen with shape %s, below the buttons', (aspect, covered) => {
    const places = onScreen(optimized.state, aspect, covered);
    for (const { across, along } of places) {
      expect(Math.abs(across)).toBeLessThanOrEqual(1);
      expect(along).toBeGreaterThanOrEqual(-1);
      expect(along).toBeLessThanOrEqual(1 - 2 * covered);
    }
    // One of the two directions is filled. Otherwise the camera could come closer.
    const width = Math.max(...places.map(({ across }) => across)) - Math.min(...places.map(({ across }) => across));
    const height = Math.max(...places.map(({ along }) => along)) - Math.min(...places.map(({ along }) => along));
    expect(Math.max(width / 2, height / (2 - 2 * covered))).toBeGreaterThan(0.8);
  });
});

describe('choreography', () => {
  const [path] = optimized.state.disk.slice(-1).map((file) => file.path);

  it('lists every event as animated or ignored, and handles the animated ones', () => {
    const crash = runFrom(small.state, small.now, { type: 'beginWrite', id: 'a', write: { kind: 'append', fileCount: 1, rowsPerFile: 1 } }, { type: 'crashWrite', id: 'a' });
    const all = [...small.events, ...optimized.events, ...vacuumed.events, ...crash.events, ...runFrom(small.state, 0, { type: 'read' }).events];
    for (const event of all) {
      const steps = choreograph([event]).steps.length;
      expect(steps > 0).toBe(EVENT_HANDLING[event.type] === 'animated');
    }
  });

  it('lights new files and darkens old ones at the same moment, when the post lands', () => {
    const plan = choreograph(optimized.events);
    const commit = plan.steps.find((step) => step.kind === 'commit');
    if (!commit || !path) throw new Error('No commit');
    const landing = commit.start + (commit.end - commit.start) * 0.6;
    const before = frameAt(plan, landing - 1);
    expect(before.notLitYet.has(path)).toBe(true);
    expect(before.stillLit.size).toBe(101);
    const after = frameAt(plan, landing + 1);
    expect([after.notLitYet.size, after.stillLit.size]).toEqual([0, 0]);
  });

  it('uses a crane for OPTIMIZE only', () => {
    expect(frameAt(choreograph(optimized.events), 10).crane).toEqual([path]);
    expect(frameAt(choreograph(small.events.slice(0, 2)), 10).crane).toEqual([]);
  });

  it('never lasts longer than the limit, and always ends in the final state', () => {
    for (const events of [small.events, optimized.events, vacuumed.events, [...small.events, ...small.events]]) {
      const plan = choreograph(events);
      expect(plan.duration).toBeLessThanOrEqual(MAX_DURATION_MS + 0.001);
      expect(frameAt(plan, plan.duration)).toBe(FINAL_FRAME);
      expect(frameAt(plan, Infinity)).toBe(FINAL_FRAME);
    }
    expect(choreograph([]).duration).toBe(0);
  });

  it('starts a query at the checkpoint, then visits each file', () => {
    const { events } = runFrom(small.state, 0, { type: 'read', version: 57 });
    const plan = choreograph(events);
    expect(frameAt(plan, 1).courier).toMatchObject({ leg: 'pier', from: 50, to: 57 });
    const last = frameAt(plan, plan.duration - 0.01).courier;
    expect(last?.leg === 'town' ? last.position : 0).toBeCloseTo(56, 0);
  });

  it('keeps vacuumed files standing until the barge takes them', () => {
    const plan = choreograph(vacuumed.events);
    expect(frameAt(plan, 0).standing.size).toBe(101);
    expect(frameAt(plan, plan.duration / 2).standing.size).toBe(51);
  });
});
