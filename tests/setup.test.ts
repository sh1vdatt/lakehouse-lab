import { describe, expect, it } from 'vitest';

// Smoke test: proves Vitest runs and compiles TypeScript.
// Engine tests will live alongside this file from build step 2.
describe('test setup', () => {
  it('runs a TypeScript test', () => {
    const add = (a: number, b: number): number => a + b;
    expect(add(2, 3)).toBe(5);
  });
});
