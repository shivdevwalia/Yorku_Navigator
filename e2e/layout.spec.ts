import { devices } from '@playwright/test';
import { expect, test, waitReady } from './fixtures';
import type { Locator, Page } from '@playwright/test';

/**
 * HUD layout: at four viewports, with a destination card open, no control overlaps another, nothing
 * leaves the screen, and the card's title is readable. Also large-text + high-contrast, and the rule
 * that a bottom sheet replaces the destination card.
 */

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

async function boxOf(name: string, loc: Locator): Promise<Box | null> {
  if ((await loc.count()) === 0 || !(await loc.first().isVisible())) return null;
  const b = await loc.first().boundingBox();
  return b ? { name, x: b.x, y: b.y, w: b.width, h: b.height } : null;
}

const overlap = (a: Box, b: Box) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;

async function hudBoxes(page: Page): Promise<Box[]> {
  const boxes = await Promise.all([
    boxOf('pill', page.locator('.overlay')),
    boxOf('search', page.getByRole('search')),
    boxOf('character', page.locator('.picker-toggle')),
    boxOf('mute', page.getByRole('button', { name: /sound/i }).first()),
    boxOf('settings', page.getByRole('button', { name: 'Settings' })),
    boxOf('help', page.getByRole('button', { name: 'Help and controls' })),
    boxOf('classes', page.getByRole('button', { name: /My classes/ })),
    boxOf('quests', page.getByRole('button', { name: /Quests/ })),
    boxOf('progress', page.getByRole('button', { name: /Progress/ })),
    boxOf('card', page.locator('.nav-card')),
    boxOf('hud', page.locator('.nav-hud')),
    boxOf('bike', page.locator('.mode-btns').getByRole('button', { name: /bike/i })),
    boxOf('fly', page.locator('.mode-btns').getByRole('button', { name: /fly|drone/i })),
    boxOf('minimap', page.getByRole('button', { name: 'Open full map' })),
    boxOf('jump', page.getByRole('button', { name: 'Jump' })),
    boxOf('hint', page.locator('.help')),
    boxOf('attribution', page.locator('.hlp-attr')),
  ]);
  return boxes.filter((b): b is Box => b !== null);
}

function clashesOf(boxes: Box[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++)
      if (overlap(boxes[i]!, boxes[j]!)) out.push(`${boxes[i]!.name} × ${boxes[j]!.name}`);
  return out;
}

async function expectCleanLayout(page: Page, w: number, h: number, required: string[]) {
  const boxes = await hudBoxes(page);
  const names = boxes.map((b) => b.name);
  for (const n of required) expect(names, `${n} should be on screen`).toContain(n);
  for (const b of boxes) {
    expect(b.x, `${b.name} left edge`).toBeGreaterThanOrEqual(-1);
    expect(b.y, `${b.name} top edge`).toBeGreaterThanOrEqual(-1);
    expect(b.x + b.w, `${b.name} right edge`).toBeLessThanOrEqual(w + 1);
    expect(b.y + b.h, `${b.name} bottom edge`).toBeLessThanOrEqual(h + 1);
  }
  expect(clashesOf(boxes)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

const CARD_URL = '/?quality=low&intro=0&tutorial=0&to=VH&from=Scott%20Library';

const VIEWPORTS = [
  { w: 360, h: 740, touch: true },
  { w: 390, h: 844, touch: true },
  { w: 768, h: 1024, touch: true },
  { w: 1600, h: 900, touch: false },
] as const;

for (const vp of VIEWPORTS) {
  test.describe(`layout ${vp.w}×${vp.h}`, () => {
    test.use({
      viewport: { width: vp.w, height: vp.h },
      hasTouch: vp.touch,
      isMobile: vp.touch,
      deviceScaleFactor: vp.touch ? 2 : 1,
      ...(vp.touch ? { userAgent: devices['Pixel 7'].userAgent } : {}),
    });

    test('destination card open: no HUD control overlaps another', async ({ page }) => {
      await page.goto(CARD_URL);
      await waitReady(page);
      await expect(page.locator('.nav-card')).toBeVisible();
      await expect(page.locator('.nav-card h2')).toHaveText('Vari Hall');
      await expectCleanLayout(page, vp.w, vp.h, [
        'pill',
        'search',
        'character',
        'settings',
        'help',
        'classes',
        'quests',
        'progress',
        'card',
        'bike',
        'fly',
        'minimap',
        'attribution',
        ...(vp.touch ? ['jump'] : ['hint']),
      ]);
      await page.screenshot({ path: `docs/screenshots/layout-${vp.w}x${vp.h}.png` });
    });

    test('large text + high contrast: still no overlaps', async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          'yorku-navigator.settings',
          JSON.stringify({ textSize: 'large', highContrast: true }),
        );
      });
      await page.goto(CARD_URL);
      await waitReady(page);
      await expect(page.locator('.nav-card')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
      await expectCleanLayout(page, vp.w, vp.h, ['search', 'classes', 'quests', 'help', 'minimap', 'card']);
      await page.screenshot({ path: `docs/screenshots/layout-${vp.w}x${vp.h}-large-contrast.png` });
    });
  });
}

test.describe('layout: bottom sheet vs destination card (phone)', () => {
  test.use({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    userAgent: devices['Pixel 7'].userAgent,
  });

  test('opening My classes / Quests hides the card; closing brings it back', async ({ page }) => {
    await page.goto(CARD_URL);
    await waitReady(page);
    const card = page.locator('.nav-card');
    await expect(card).toBeVisible();

    await page.getByRole('button', { name: /My classes/ }).tap();
    const classes = page.getByRole('dialog', { name: 'My classes' });
    await expect(classes).toBeVisible();
    await expect(card).toBeHidden();
    await page.screenshot({ path: 'docs/screenshots/layout-360x740-sheet.png' });
    await classes.getByRole('button', { name: 'Close' }).tap();
    await expect(card).toBeVisible();

    await page.getByRole('button', { name: /Quests/ }).tap();
    await expect(page.getByRole('dialog', { name: 'Quests' })).toBeVisible();
    await expect(card).toBeHidden();
  });

  test('every top-row and strip button can actually be tapped (nothing on top)', async ({ page }) => {
    await page.goto(CARD_URL);
    await waitReady(page);
    for (const name of [/sound/i, 'Settings', 'Help and controls', /My classes/, /Quests/, /Progress/]) {
      const loc = page.getByRole('button', { name }).first();
      const b = (await loc.boundingBox())!;
      const top = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x!, y!)?.closest('button')?.getAttribute('aria-label') ?? null,
        [b.x + b.width / 2, b.y + b.height / 2],
      );
      expect(top, `${String(name)} is covered`).toBe(await loc.getAttribute('aria-label'));
    }
  });

  test('route active: turn HUD sits clear of the top rows and corner controls', async ({ page }) => {
    await page.goto(CARD_URL);
    await waitReady(page);
    await page.locator('.nav-card').getByRole('button', { name: 'Go' }).tap();
    await expect(page.locator('.nav-hud')).toBeVisible();
    await expectCleanLayout(page, 360, 740, ['search', 'classes', 'hud', 'minimap', 'bike']);
    await page.screenshot({ path: 'docs/screenshots/layout-360x740-route.png' });
  });
});
