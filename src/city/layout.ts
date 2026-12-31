import type { FileFact, TableFacts } from '../engine/inspect';

// Pure: table facts in, positions out. One unit is roughly the width of a small shed.
//
// The lake is in front (z above 0) and the land is behind it (z below 0). Plots are given
// out in the order files were first written, and a deleted file keeps its plot. So a
// building never moves.

/** Floor area follows bytes: a 20 MB file is 9 units wide. */
const SIDE_PER_SQRT_BYTE = 9 / Math.sqrt(20_001_000);
const MIN_SIDE = 0.3;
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

export type Plot = {
  /** The first file it stands for. */
  readonly key: string;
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
    plots.push({ key: first.path, files: group, x: left + x + side / 2, z: rowFront - side / 2, side });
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
