import { expect, searchBox, shot, test, waitReady } from './fixtures';

test('intro: title card + Skip, HUD hidden during intro then visible', async ({ page }) => {
  await page.goto('/?quality=low&intro=1&tutorial=0');
  const skip = page.getByRole('button', { name: /Skip/ });
  await expect(skip).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.intro-title')).toHaveText('YorkU Navigator');
  await expect(page.locator('.hud-fade')).toHaveClass(/hidden/);
  // The loading screen covers the intro at first, and the title card fades in on a timeline: screenshot
  // only once the loading screen is gone and the card is (almost) fully opaque.
  await expect(page.locator('.loading.done')).toBeAttached({ timeout: 90_000 });
  await expect
    .poll(() => page.locator('.intro-card').evaluate((el) => Number(getComputedStyle(el).opacity)), {
      timeout: 60_000,
    })
    .toBeGreaterThan(0.9);
  await shot(page, 'desktop-intro');
  await skip.click();
  await expect(page.locator('.intro')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('.hud-fade')).not.toHaveClass(/hidden/);
  await expect(searchBox(page)).toBeVisible();
});

test('reduced-motion setting skips the intro and persists across reload', async ({ page }) => {
  await page.goto('/?quality=low&intro=0&tutorial=0');
  await waitReady(page);
  await page.keyboard.press(',');
  const dlg = page.getByRole('dialog', { name: 'Settings' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('radio', { name: 'On' }).first().check({ force: true });
  await page.keyboard.press('Escape');
  const stored = await page.evaluate(() => localStorage.getItem('yorku-navigator.settings'));
  expect(stored).toContain('"reducedMotion":"on"');

  // intro=1 would normally force the flyover; with reduced motion it must not play
  await page.goto('/?quality=low&intro=1&tutorial=0');
  await waitReady(page);
  await expect(page.locator('.intro')).toHaveCount(0);
  await expect(searchBox(page)).toBeVisible();
});
