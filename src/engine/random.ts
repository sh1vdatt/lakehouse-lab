// Seeded random numbers, so the same seed always gives the same run.
// Not suitable for security or statistics.

export type Random = {
  /** Whole number from min to max, both included. */
  int(min: number, max: number): number;
  /** GUID-shaped text for file names and table ids. */
  guid(): string;
  /** The value to store in the table state for the next action. */
  state(): number;
};

export function createRandom(startState: number): Random {
  let current = startState >>> 0;

  // Step a 32-bit counter, then scramble it. Both steps are reversible, so a value
  // cannot repeat until all 2^32 values have been used.
  const next = (): number => {
    current = (current + 0x9e3779b9) >>> 0;
    let mixed = Math.imul(current ^ (current >>> 16), 0x45d9f3b);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
    return (mixed ^ (mixed >>> 16)) >>> 0;
  };

  return {
    int: (min, max) => min + Math.floor((next() / 2 ** 32) * (max - min + 1)),
    guid: () => {
      const hex = [next(), next(), next(), next()]
        .map((part) => part.toString(16).padStart(8, '0'))
        .join('');
      return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
      ].join('-');
    },
    state: () => current,
  };
}
