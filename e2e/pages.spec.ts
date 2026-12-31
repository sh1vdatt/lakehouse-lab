import { CHALLENGES } from '../src/scenes/challenges';
import { FREE_PLAY_TOOLS, TOOLS } from '../src/scenes/tools';
import { expect, expectNoSidewaysScroll, test, WIDTHS } from './helpers';

for (const [name, viewport] of Object.entries(WIDTHS)) {
  test.describe(name, () => {
    test.use({ viewport });

    test('no page scrolls sideways', async ({ page }) => {
      for (const route of ['', 'play', 'challenges', 'open', 'advisor', 'accuracy', 'no-such-page']) {
        await page.goto(`./#/${route}`);
        await expect(page.locator('h1')).toBeVisible();
        await expectNoSidewaysScroll(page);
      }
    });

    test('free play: every tool works', async ({ page }) => {
      await page.goto('./#/play');
      for (const id of FREE_PLAY_TOOLS) await page.getByRole('button', { name: TOOLS[id].label, exact: true }).click();
      await expect(page.locator('main')).not.toContainText(/undefined|NaN|Infinity/);
      await expectNoSidewaysScroll(page);
    });

    test('opens a log folder without sending it anywhere', async ({ page }) => {
      await page.goto('./#/open');
      await page.locator('#folder').setInputFiles('tests/fixtures/delta-rs');
      await expect(page.getByText('Versions 0 to 8')).toBeVisible();
      await page.getByRole('button', { name: 'Run a simulated query' }).click();
      await expect(page.getByText(/Query on version 8/)).toBeVisible();
      await expectNoSidewaysScroll(page);
    });
  });
}

for (const challenge of CHALLENGES) {
  test(`challenge ${challenge.id} can be solved`, async ({ page }) => {
    await page.goto(`./#/challenge/${challenge.id}`);
    await expect(page.getByText('Not met').first()).toBeVisible();
    for (const id of challenge.solution) await page.getByRole('button', { name: TOOLS[id].label, exact: true }).click();
    await expect(page.getByText(/^Solved in/)).toBeVisible();
  });
}

test('the sample table opens, and leads to advice', async ({ page }) => {
  await page.goto('./#/open');
  await page.getByRole('button', { name: 'Try a made-up sample' }).click();
  await page.getByRole('button', { name: 'Get advice for this table' }).click();
  await expect(page.getByRole('heading', { name: 'Advice' })).toBeVisible();
});

test('a folder that is not a log gives a clear message', async ({ page }) => {
  await page.goto('./#/open');
  await page.locator('#folder').setInputFiles('public');
  await expect(page.getByRole('alert')).toBeVisible();
});
