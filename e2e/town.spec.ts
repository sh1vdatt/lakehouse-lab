import { expect, test } from './helpers';

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeEach(async ({ page }) => {
  await page.goto('./#/scene/3');
  const hasWebGl = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
  test.skip(!hasWebGl, 'This browser has no WebGL here');
  await expect(page.locator('.town')).toHaveAttribute('data-frames', /\d/);
});

const read = (page: import('@playwright/test').Page, name: string) => page.locator('.town').evaluate((town, key) => Number((town as HTMLElement).dataset[key]), name);

test('stays under 100 draw calls, and draws nothing while idle', async ({ page }) => {
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await expect(page.locator('.town')).toHaveAttribute('data-playing', 'false', { timeout: 15_000 });
  expect(await read(page, 'drawCalls')).toBeLessThan(100);
  await page.waitForTimeout(300);
  const frames = await read(page, 'frames');
  await page.waitForTimeout(1_000);
  expect(await read(page, 'frames')).toBe(frames);
});

test('Skip ends the animation', async ({ page }) => {
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('.town')).toHaveAttribute('data-playing', 'false');
});

test('comes back after a visit to another tab', async ({ page }) => {
  await page.getByRole('tab', { name: 'Files' }).click();
  // The town closes its WebGL context half a second later.
  await page.waitForTimeout(1_000);
  await page.getByRole('tab', { name: 'Town' }).click();
  await expect(page.locator('.town')).toHaveAttribute('data-frames', /\d/);
});

test('offers another try when WebGL stops', async ({ page }) => {
  await page.locator('.town canvas').evaluate((canvas) => {
    (canvas as HTMLCanvasElement).getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(page.locator('.block, .empty').first()).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('tab', { name: 'Town' }).click();
  await expect(page.locator('.town')).toHaveAttribute('data-frames', /\d/);
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('nothing moves', async ({ page }) => {
    await page.getByRole('button', { name: 'Load', exact: true }).click();
    await expect(page.getByText('100 files added')).toBeVisible();
    await expect(page.locator('.town')).toHaveAttribute('data-playing', 'false');
    await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0);
  });
});
