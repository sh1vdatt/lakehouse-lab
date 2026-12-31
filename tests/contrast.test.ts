import { describe, expect, it } from 'vitest';
import { COLORS, PAINTS } from '../src/city/materials';
import { PAINT_COUNT } from '../src/city/paint';

const css = Object.values(import.meta.glob<string>('../src/ui/styles.css', { query: '?raw', import: 'default', eager: true }))[0] ?? '';
const color = (name: string): string => {
  const value = new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css)?.[1];
  if (value === undefined) throw new Error(`No colour --${name}`);
  return value;
};

// https://www.w3.org/TR/WCAG22/#dfn-relative-luminance and #dfn-contrast-ratio
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const share = parseInt(hex.slice(at, at + 2), 16) / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const SURFACES = ['page', 'paper', 'sky', 'water', 'query-soft', 'danger-soft', 'deep'] as const;
const FILLS = [
  'active', 'active-cream', 'active-peach', 'active-blush', 'glow', 'roof-coral', 'roof-rose', 'roof-brick',
  'stone', 'wood', 'removed', 'orphan', 'hill', 'land',
] as const;

describe('colours', () => {
  it.each(SURFACES.flatMap((back) => ['text', 'muted', 'query', 'danger'].map((ink) => [ink, back] as const)))(
    'text in --%s is readable on --%s (WCAG AA, 4.5)',
    (ink, back) => {
      expect(contrast(color(ink), color(back))).toBeGreaterThanOrEqual(4.5);
    },
  );
  it.each(FILLS)('dark text is readable on --%s', (back) => {
    expect(contrast(color('ink'), color(back))).toBeGreaterThanOrEqual(4.5);
  });
  it('light text is readable on the main button', () => {
    expect(contrast(color('paper'), color('ink'))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['ink', 'cost-log', 'cost-open', 'cost-read', 'cost-marks'])('--%s stands out from the paper (WCAG AA, 3)', (name) => {
    expect(contrast(color(name), color('paper'))).toBeGreaterThanOrEqual(3);
  });
  it('the town and the page use the same colours', () => {
    for (const [name, value] of Object.entries(COLORS)) expect([name, color(name)]).toEqual([name, value]);
    for (const [index, [wall, roof]] of PAINTS.entries()) {
      const rule = new RegExp(`\\.block\\.${index === 0 ? 'active' : `paint-${index}`}[^{]*{([^}]*)}`).exec(css)?.[1] ?? '';
      expect(color(/--wall: var\(--([a-z-]+)\)/.exec(rule)?.[1] ?? '')).toBe(wall);
      // The last paint keeps the roof of the first one.
      expect(color(/--roof: var\(--([a-z-]+)\)/.exec(rule)?.[1] ?? 'roof-coral')).toBe(roof);
    }
    expect(PAINTS).toHaveLength(PAINT_COUNT);
  });
});
