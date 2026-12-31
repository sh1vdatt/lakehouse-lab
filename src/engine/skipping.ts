import { statsOf } from './log';
import type { AddFile, Filter } from './types';

/**
 * A file can be skipped only when its min and max prove that no row matches. Missing
 * stats, or stats of another type, prove nothing, so the file must be read.
 * https://github.com/delta-io/delta/blob/master/PROTOCOL.md#per-file-statistics
 */
export function canSkip(file: AddFile, filter: Filter): boolean {
  const stats = statsOf(file);
  const min = stats?.minValues[filter.column];
  const max = stats?.maxValues[filter.column];
  return (min !== undefined && isLess(filter.max, min)) || (max !== undefined && isLess(max, filter.min));
}

function isLess(a: string | number, b: string | number): boolean {
  if (typeof a === 'number' && typeof b === 'number') return a < b;
  if (typeof a === 'string' && typeof b === 'string') return a < b;
  return false;
}
