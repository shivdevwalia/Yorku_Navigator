import { devices } from '@playwright/test';
import { CALM, expect, test, waitReady } from './fixtures';
import type { Locator, Page } from '@playwright/test';

// Phone: 360×740, touch. (Chromium only, so we take the viewport/touch bits of a device profile, not its UA.)
test.use({
  viewport: { width: 360, height: 740 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
  userAgent: devices['Pixel 7'].userAgent,
});

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

async function boxOf(name: string, loc: Locator): Promise<Box | null> {
  if ((await loc.count()) === 0) return null;
  const b = await loc.first().boundingBox();
  return b ? { name, x: b.x, y: b.y, w: b.width, h: b.height } : null;
}

const overlap = (a: Box, b: Box) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;

async function hudBoxes(page: Page): Promise<Box[]> {
  await page.goto(`/?${CALM}`);
  await waitReady(page);
  return (
    await Promise.all([
      boxOf('search', page.getByRole('search')),
      boxOf('minimap', page.getByRole('button', { name: 'Open full map' })),
      boxOf('mute', page.getByRole('button', { name: /sound|mute|unmute/i }).first()),
      boxOf('help', page.getByRole('button', { name: 'Help and controls' })),
      boxOf('settings', page.getByRole('button', { name: 'Settings' })),
      boxOf('classes', page.locator('.cls-fab')),
      boxOf('quests', page.getByRole('button', { name: /Quests/ })),
      boxOf('progress', page.getByRole('button', { name: /Progress/ })),
      boxOf('bike', page.getByRole('button', { name: /bike/i })),
      boxOf('drone', page.getByRole('button', { name: /drone/i })),
      boxOf('jump', page.getByRole('button', { name: 'Jump' })),
    ])
  ).filter((b): b is Box => b !== null);
}

function clashesOf(boxes: Box[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++)
      if (overlap(boxes[i]!, boxes[j]!)) out.push(`${boxes[i]!.name} × ${boxes[j]!.name}`);
  return out;
}

test('phone 360×740: HUD controls are on screen; touch controls appear', async ({ page }) => {
  const boxes = await hudBoxes(page);
  const names = boxes.map((b) => b.name);
  for (const n of ['search', 'minimap', 'help', 'settings', 'classes', 'quests', 'bike', 'jump']) {
    expect(names, `${n} should be on screen`).toContain(n);
  }
  for (const b of boxes) {
    expect(b.x, `${b.name} left edge`).toBeGreaterThanOrEqual(-1);
    expect(b.x + b.w, `${b.name} right edge`).toBeLessThanOrEqual(361);
    expect(b.y + b.h, `${b.name} bottom edge`).toBeLessThanOrEqual(741);
  }
  await expect(page.locator('.touch-controls')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Jump' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/e2e-phone-hud.png' });
});

// KNOWN ISSUE (found by this suite, reported in the PR): on a 360×740 phone the search bar overlaps the
// mute and classes buttons and the minimap overlaps the Fly button. `test.fail` keeps CI green now and
// turns red once the layout is fixed, which is the cue to delete the test.fail line.
test('phone 360×740: no HUD control overlaps another', async ({ page }) => {
  test.fail(true, 'phone HUD overlaps (search×mute, search×classes, minimap×drone)');
  expect(clashesOf(await hudBoxes(page))).toEqual([]);
});

test('phone: destination card, panels and tutorial fit the screen', async ({ page }) => {
  await page.goto('/?quality=low&intro=0&tutorial=0&to=VH&from=Scott%20Library');
  await waitReady(page);
  await expect(page.locator('.nav-card')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/e2e-phone-card.png' });

  await page.keyboard.press('c'); // the button is under the search bar on phones (see PR: issues found)
  const dlg = page.getByRole('dialog', { name: 'My classes' });
  await expect(dlg).toBeVisible();
  const b = (await dlg.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(-1);
  expect(b.x + b.width).toBeLessThanOrEqual(361);
  expect(b.y + b.height).toBeLessThanOrEqual(741);
  await page.screenshot({ path: 'docs/screenshots/e2e-phone-classes.png' });
  await dlg.getByRole('button', { name: 'Close' }).click();

  await page.keyboard.press('q');
  await expect(page.getByRole('dialog', { name: 'Quests' })).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/e2e-phone-quests.png' });
});

test('phone: tutorial shows touch wording', async ({ page }) => {
  await page.goto('/?quality=low&intro=0&tutorial=1');
  await waitReady(page);
  const tour = page.getByRole('dialog', { name: 'Quick tour' });
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText(/joystick/i);
  await page.screenshot({ path: 'docs/screenshots/e2e-phone-tutorial.png' });
});
