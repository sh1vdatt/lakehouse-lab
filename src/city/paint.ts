/**
 * Four warm paints, so a hundred small files do not look like one block. They mean the same
 * thing: this version uses the file. A file has the same paint in the town and in the Files view.
 */
export const PAINT_COUNT = 4;

export function paintOf(fileIndex: number): number {
  return (fileIndex * 7 + Math.floor(fileIndex / 3) * 2) % PAINT_COUNT;
}
