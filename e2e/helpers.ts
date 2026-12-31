import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Every test fails if the page logs an error, throws, or talks to another server. */
export const test = base.extend<{ watch: undefined }>({
  watch: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(`Uncaught: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
      });
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.protocol.startsWith('http') && url.origin !== new URL(baseURL ?? '').origin) problems.push(`Request to ${url.origin}`);
      });
      await use(undefined);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const WIDTHS = { desktop: { width: 1280, height: 800 }, phone: { width: 375, height: 740 } } as const;

export async function turnWebGlOff(page: Page) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...args: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      return String(args[0]).startsWith('webgl') ? null : original.apply(this, args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra).toBeLessThanOrEqual(0);
}

/** Plays a scene to its last step, checking each step on the way. */
export async function playScene(page: Page) {
  const guide = page.getByRole('region', { name: 'Guide' });
  for (let step = 1; ; step++) {
    await expect(guide.getByText(new RegExp(`^Step ${step} of `))).toBeVisible();
    const options = guide.locator('.question button');
    if (await options.count()) await options.first().click();
    const action = guide.locator(':scope > button');
    if (await action.count()) await action.click();
    await expectNoSidewaysScroll(page);
    await expect(page.locator('main')).not.toContainText(/undefined|NaN|Infinity/);
    const next = guide.getByRole('button', { name: 'Next', exact: true });
    if ((await next.count()) === 0) break;
    await next.click();
  }
  await expect(guide.getByText('The trade-off:')).toBeVisible();
}
