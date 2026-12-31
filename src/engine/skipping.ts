import { statsOf } from './log';
import type { AddFile, Filter } from './types';

/**
 * A file can be skipped only when its min and max prove that no row matches. Missing
 * stats, or stats of another type, prove nothing, so the file must be read.
 *
 * The bounds may be wider than the rows that are left after a deletion vector. That is
 * still safe: it can only make a reader open a file it did not need.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#per-file-statistics
 */
export function canSkip(file: AddFile, filter: Filter): boolean {
  const stats = statsOf(file);
  const min = known(stats?.minValues[filter.column]);
  const max = known(stats?.maxValues[filter.column]);
  return (min !== undefined && isLess(filter.max, min)) || (max !== undefined && isLess(max, filter.min));
}

/**
 * JavaScript cannot hold whole numbers above 2^53 exactly, so a min or max that large
 * may be off by a little. Such a value must not be used to skip a file.
 */
function known(value: string | number | undefined | null): string | number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number' && Math.abs(value) > Number.MAX_SAFE_INTEGER) return undefined;
  return value;
}

function isLess(a: string | number, b: string | number): boolean {
  if (typeof a === 'number' && typeof b === 'number') return a < b;
  if (typeof a === 'string' && typeof b === 'string') return a < b;
  return false;
}

export function describeFilter({ column, min, max }: Filter): string {
  return min === max ? `${column} = ${min}` : `${column} BETWEEN ${min} AND ${max}`;
}
