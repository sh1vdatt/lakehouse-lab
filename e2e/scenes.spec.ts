import { expect, playScene, test, turnWebGlOff, WIDTHS } from './helpers';

for (const [name, viewport] of Object.entries(WIDTHS)) {
  test.describe(name, () => {
    test.use({ viewport });

    for (const number of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      test(`scene ${number} plays to the end`, async ({ page }) => {
        await page.goto(`./#/scene/${number}`);
        await playScene(page);
      });
    }

    test('scene 3 works with the keyboard alone', async ({ page, browserName }) => {
      // Safari on a Mac reaches buttons with Option+Tab.
      const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      const press = async (label: RegExp, key: string) => {
        for (let i = 0; i < 60; i++) {
          await page.keyboard.press(tab);
          const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');
          if (label.test(focused.trim())) return page.keyboard.press(key);
        }
        throw new Error(`Could not reach ${label} with the keyboard`);
      };
      await page.goto('./');
      await press(/^Start with scene 3$/, 'Enter');
      await expect(page.getByText('Step 1 of 5')).toBeVisible();
      await press(/^Load$/, 'Enter');
      await press(/^Next$/, 'Enter');
      await expect(page.getByText('Step 2 of 5')).toBeVisible();
      await press(/20 times/, 'Space');
      await press(/^Next$/, 'Enter');
      await press(/^Run query$/, 'Enter');
      await expect(page.getByText('5,221 ms').first()).toBeVisible();
      await press(/^Next$/, 'Enter');
      await expect(page.getByText('Step 4 of 5')).toBeVisible();
      await press(/^Next$/, 'Enter');
      await expect(page.getByText('The trade-off:')).toBeVisible();
    });
  });
}

for (const number of [1, 2, 3, 4, 5]) {
  test(`scene ${number} works on the Files tab`, async ({ page }) => {
    await page.goto('./#/scene/9');
    await page.getByRole('tab', { name: 'Files' }).click();
    // The choice stays when you move to another scene.
    await page.goto(`./#/scene/${number}`);
    await playScene(page);
    await expect(page.locator('.block').first()).toBeVisible();
  });

  test(`scene ${number} works without WebGL`, async ({ page }) => {
    await turnWebGlOff(page);
    await page.goto(`./#/scene/${number}`);
    await playScene(page);
    await expect(page.getByText('needs WebGL')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Town' })).toBeDisabled();
    await expect(page.locator('.block').first()).toBeVisible();
  });
}
