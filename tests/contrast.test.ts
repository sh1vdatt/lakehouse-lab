import { describe, expect, it } from 'vitest';
import { COLORS } from '../src/city/materials';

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

describe('colours', () => {
  it.each(['page', 'panel', 'raised'].flatMap((back) => ['text', 'muted', 'query', 'danger', 'active'].map((ink) => [ink, back] as const)))(
    'text in --%s is readable on --%s (WCAG AA, 4.5)',
    (ink, back) => {
      expect(contrast(color(ink), color(back))).toBeGreaterThanOrEqual(4.5);
    },
  );
  it.each(['active', 'query'])('dark text is readable on --%s', (back) => {
    expect(contrast(color('ink'), color(back))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['control', 'active', 'removed', 'orphan', 'cost-log', 'cost-open', 'cost-read', 'cost-marks'])('--%s stands out from the panel (WCAG AA, 3)', (name) => {
    expect(contrast(color(name), color('panel'))).toBeGreaterThanOrEqual(3);
  });
  it('the town and the page use the same colours', () => {
    for (const name of ['active', 'removed', 'orphan', 'query', 'text', 'danger'] as const) expect(COLORS[name]).toBe(color(name));
  });
});
