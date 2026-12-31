import type { FileFact, TableFacts } from '../engine/inspect';

// Pure: table facts in, positions out. One unit is roughly the width of a small shed.
//
// The lake is in front (z above 0) and the land is behind it (z below 0). Plots are given
// out in the order files were first written, and a deleted file keeps its plot. So a
// building never moves.

/** Floor area follows bytes: a 20 MB file is 9 units wide. */
const SIDE_PER_SQRT_BYTE = 9 / Math.sqrt(20_001_000);
const MIN_SIDE = 0.7;
const GAP = 0.35;
/** One table alone gets longer rows, so big files do not pile up into a narrow strip. */
const ROW_WIDTH_ALONE = 30;
const ROW_WIDTH = 16;
const DISTRICT_GAP = 3;
const SHORE = 1.2;
const PIER_LENGTH = 16;
const MAX_POST_GAP = 1.2;
export const BUILDING_HEIGHT = 1.1;
export const MAX_BUILDINGS = 2_000;
/** A wide warehouse has several gables next to each other. */
const BAY_WIDTH = 1.5;
/** Free space around the town when the camera fits it. */
const VIEW_MARGIN = 2;

export type Plot = {
  /** The first file it stands for. */
  readonly key: string;
  /** The place of that file in the table's list of files. */
  readonly index: number;
  /** More than one only when the table has more files than the town can draw. */
  readonly files: readonly FileFact[];
  readonly x: number;
  readonly z: number;
  readonly side: number;
};

export type PierPost = { readonly version: number; readonly x: number; readonly z: number; readonly hasCheckpoint: boolean; readonly isBroken: boolean };

export type District = {
  readonly id: string;
  readonly label: string;
  readonly centerX: number;
  readonly plots: readonly Plot[];
  readonly posts: readonly PierPost[];
  readonly pierLength: number;
  readonly filesPerBuilding: number;
};

export type Bounds = { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
export type TownLayout = { readonly districts: readonly District[]; readonly bounds: Bounds };

export type TownTable = { readonly id: string; readonly label: string; readonly facts: TableFacts };

export function sideOf(bytes: number, scale = 1): number {
  return Math.max(MIN_SIDE, SIDE_PER_SQRT_BYTE * scale * Math.sqrt(bytes));
}

/**
 * `scale` shrinks or grows all buildings alike. Only an imported table uses it: its files
 * can be any size, and it never changes, so nothing can move.
 */
export function layoutTown(tables: readonly TownTable[], scale = 1): TownLayout {
  const limit = Math.floor(MAX_BUILDINGS / Math.max(1, tables.length));
  const rowWidth = tables.length > 1 ? ROW_WIDTH : ROW_WIDTH_ALONE;
  const districts = tables.map((table, index): District => {
    const left = index * (ROW_WIDTH + DISTRICT_GAP);
    const { files, commits } = table.facts;
    const filesPerBuilding = Math.max(1, Math.ceil(files.length / limit));
    const postGap = Math.min(MAX_POST_GAP, PIER_LENGTH / Math.max(1, commits.length));
    const centerX = left + ROW_WIDTH / 2;
    return {
      id: table.id,
      label: table.label,
      centerX,
      plots: placePlots(files, filesPerBuilding, left, rowWidth, scale),
      posts: commits.map((commit, position) => ({
        version: commit.version,
        x: centerX,
        z: SHORE + postGap * (position + 0.5),
        hasCheckpoint: commit.hasCheckpoint,
        isBroken: commit.missingFiles > 0,
      })),
      pierLength: Math.max(3, postGap * commits.length),
      filesPerBuilding,
    };
  });
  return { districts, bounds: boundsOf(districts) };
}

/** Fills rows from the shore backwards. A row is closed before the next one starts. */
function placePlots(files: readonly FileFact[], perBuilding: number, left: number, rowWidth: number, scale: number): Plot[] {
  const plots: Plot[] = [];
  let x = 0;
  let rowFront = 0;
  let rowDepth = 0;
  for (let index = 0; index < files.length; index += perBuilding) {
    const group = files.slice(index, index + perBuilding);
    const [first] = group;
    if (first === undefined) break;
    const side = sideOf(group.reduce((total, file) => total + file.size, 0), scale);
    if (x > 0 && x + side > rowWidth) {
      rowFront -= rowDepth + GAP;
      rowDepth = 0;
      x = 0;
    }
    plots.push({ key: first.path, index, files: group, x: left + x + side / 2, z: rowFront - side / 2, side });
    x += side + GAP;
    rowDepth = Math.max(rowDepth, side);
  }
  return plots;
}

function boundsOf(districts: readonly District[]): Bounds {
  const bounds = { minX: 0, maxX: ROW_WIDTH, minZ: -8, maxZ: 6 };
  for (const district of districts) {
    bounds.maxX = Math.max(bounds.maxX, district.centerX + ROW_WIDTH / 2);
    bounds.maxZ = Math.max(bounds.maxZ, SHORE + district.pierLength);
    for (const plot of district.plots) {
      bounds.minZ = Math.min(bounds.minZ, plot.z - plot.side / 2);
      bounds.maxX = Math.max(bounds.maxX, plot.x + plot.side / 2);
    }
  }
  return bounds;
}

export function baysOf(plot: Plot): number {
  return Math.max(1, Math.round(plot.side / BAY_WIDTH));
}

type Vector = readonly [x: number, y: number, z: number];
export type View = { readonly target: Vector; readonly distance: number };

/**
 * Where a camera must stand to see everything inside the bounds, at any screen shape, with
 * the town in the middle. `direction` points from the town to the camera and has length 1.
 * `covered` is the share of the picture, from the top, that has buttons on it.
 */
export function fitView(bounds: Bounds, direction: Vector, fovDegrees: number, aspect: number, covered = 0): View {
  const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const [dx, dy, dz] = direction;
  const flat = Math.hypot(dx, dz);
  const right: Vector = [dz / flat, 0, -dx / flat];
  const up: Vector = [(-dx * dy) / flat, flat, (-dz * dy) / flat];
  const tall = Math.tan((fovDegrees * Math.PI) / 360);

  const corners: Vector[] = [];
  for (const x of [bounds.minX - VIEW_MARGIN, bounds.maxX + VIEW_MARGIN]) {
    for (const z of [bounds.minZ - VIEW_MARGIN, bounds.maxZ + VIEW_MARGIN]) {
      for (const y of [0, BUILDING_HEIGHT + 1]) corners.push([x, y, z]);
    }
  }
  // Seen from distance D, a corner is on screen when it is less than (D - depth) * slope away from the
  // middle. `ahead` is the slope towards the right or the top, `behind` towards the left or the bottom.
  const sides = { axis: right, ahead: tall * aspect, behind: tall * aspect };
  const heights = { axis: up, ahead: tall * (1 - 2 * covered), behind: tall };
  const closest = ({ axis, ahead, behind }: typeof sides) => {
    const high = Math.max(...corners.map((corner) => dot(corner, axis) + dot(corner, direction) * ahead));
    const low = Math.min(...corners.map((corner) => dot(corner, axis) - dot(corner, direction) * behind));
    return (high - low) / (ahead + behind);
  };
  const distance = Math.max(closest(sides), closest(heights));

  // Near things look bigger, so the middle on screen is not the middle of the land. Close in on it.
  const middle = ({ axis, ahead, behind }: typeof sides) => {
    const places = corners.map((corner) => dot(corner, axis));
    let [low, high] = [Math.min(...places), Math.max(...places)];
    for (let round = 0; round < 40; round++) {
      const guess = (low + high) / 2;
      const onScreen = corners.map((corner) => (dot(corner, axis) - guess) / (distance - dot(corner, direction)));
      if (Math.max(...onScreen) + Math.min(...onScreen) > ahead - behind) low = guess;
      else high = guess;
    }
    return (low + high) / 2;
  };
  const across = middle(sides);
  const along = middle(heights);
  // Slide the target along the line of sight until it lies on the ground.
  const slide = (along * up[1]) / dy;
  const target: Vector = [across * right[0] + along * up[0] - slide * dx, 0, across * right[2] + along * up[2] - slide * dz];
  return { target, distance: distance + slide };
}

/** For an imported table: the size at which its biggest files are about 6 units wide. */
export function scaleFor(facts: TableFacts): number {
  const biggest = facts.files.reduce((size, file) => Math.max(size, file.size), 1);
  return 6 / (SIDE_PER_SQRT_BYTE * Math.sqrt(biggest));
}

/** How a building looks. Every look differs in shape or pattern, not only in colour. */
export type Look = 'lit' | 'dark' | 'unfinished' | 'scaffold' | 'empty';

export function lookOf(plot: Plot): Look {
  const { files } = plot;
  if (files.every((file) => file.isGone)) return 'empty';
  if (files.some((file) => file.state === 'active' && !file.isGone)) return 'lit';
  if (files.some((file) => file.state === 'orphan')) return 'scaffold';
  if (files.some((file) => file.state === 'writing')) return 'unfinished';
  return 'dark';
}
