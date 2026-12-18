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
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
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
      await expectCleanLayout(page, vp.w, vp.h, [
        'search',
        'classes',
        'quests',
        'help',
        'minimap',
        'card',
      ]);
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

  test('every top-row and strip button can actually be tapped (nothing on top)', async ({
    page,
  }) => {
    await page.goto(CARD_URL);
    await waitReady(page);
    for (const name of [
      /sound/i,
      'Settings',
      'Help and controls',
      /My classes/,
      /Quests/,
      /Progress/,
    ]) {
      const loc = page.getByRole('button', { name }).first();
      const b = (await loc.boundingBox())!;
      const top = await page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x!, y!)?.closest('button')?.getAttribute('aria-label') ?? null,
        [b.x + b.width / 2, b.y + b.height / 2],
      );
      expect(top, `${String(name)} is covered`).toBe(await loc.getAttribute('aria-label'));
    }
  });

  test('route active: turn HUD sits clear of the top rows and corner controls', async ({
    page,
  }) => {
    await page.goto(CARD_URL);
    await waitReady(page);
    await page.locator('.nav-card').getByRole('button', { name: 'Go' }).tap();
    await expect(page.locator('.nav-hud')).toBeVisible();
    await expectCleanLayout(page, 360, 740, ['search', 'classes', 'hud', 'minimap', 'bike']);
    await page.screenshot({ path: 'docs/screenshots/layout-360x740-route.png' });
  });
});

/** The element actually hit at the centre of `loc` is `loc` itself (or inside it). */
async function reachable(loc: Locator): Promise<boolean> {
  const b = await loc.boundingBox();
  if (!b) return false;
  return loc.evaluate(
    (el, [x, y]) => {
      const hit = document.elementFromPoint(x!, y!);
      return !!hit && (hit === el || el.contains(hit));
    },
    [b.x + b.width / 2, b.y + b.height / 2],
  );
}

test.describe('layout: landscape phone 844×390 (MOB-01)', () => {
  test.use({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    userAgent: devices['Pixel 7'].userAgent,
  });

  for (const large of [false, true]) {
    test(`destination card: every action is on screen and tappable${large ? ' (Large text)' : ''}`, async ({
      page,
    }) => {
      if (large) {
        await page.addInitScript(() => {
          localStorage.setItem('yorku-navigator.settings', JSON.stringify({ textSize: 'large' }));
        });
      }
      await page.goto(CARD_URL);
      await waitReady(page);
      const card = page.locator('.nav-card');
      await expect(card).toBeVisible();
      expect((await card.boundingBox())!.height).toBeGreaterThan(150);
      for (const name of [/^Go/, 'Fly me there', 'Teleport', 'Cancel']) {
        const btn = card.getByRole('button', { name });
        await expect(btn).toBeInViewport();
        expect(await reachable(btn), `${String(name)} is covered`).toBe(true);
      }
      await expectCleanLayout(page, 844, 390, [
        'search',
        'card',
        'classes',
        'minimap',
        'bike',
        'jump',
      ]);
      await page.screenshot({
        path: `docs/screenshots/layout-844x390${large ? '-large' : ''}.png`,
      });
    });
  }

  test('tapping the search icon focuses the input (MOB-04)', async ({ page }) => {
    await page.goto('/?quality=low&intro=0&tutorial=0');
    await waitReady(page);
    const icon = (await page.locator('.nav-search-icon').boundingBox())!;
    await page.touchscreen.tap(icon.x + icon.width / 2, icon.y + icon.height / 2);
    await expect(page.getByRole('combobox')).toBeFocused();
  });
});

test.describe('large text scales the HUD (UI-02)', () => {
  test('search, buttons, hint strip, attribution and the tutorial grow with Large', async ({
    page,
  }) => {
    const sizes = async () =>
      page.evaluate(() => {
        const px = (sel: string) =>
          parseFloat(getComputedStyle(document.querySelector(sel)!).fontSize);
        return {
          search: px('.nav-search input'),
          btn: px('.nav-card .nav-btn'),
          hint: px('.help'),
          attr: px('.hlp-attr'),
        };
      });
    await page.goto(CARD_URL);
    await waitReady(page);
    await expect(page.locator('.nav-card')).toBeVisible();
    const normal = await sizes();
    await page.evaluate(() => (document.documentElement.dataset.textSize = 'large'));
    const large = await sizes();
    for (const k of Object.keys(normal) as (keyof typeof normal)[]) {
      expect(large[k] / normal[k], k).toBeCloseTo(1.25, 2);
    }
  });
});

// Fly mode on touch (MODE-06 / MOB-07): the drone ▲▼ buttons sit clear of every HUD control, on
// screen, nothing on top of them, and the Jump button is gone while flying.
for (const vp of [
  { w: 844, h: 390 },
  { w: 360, h: 740 },
  { w: 390, h: 844 },
  { w: 768, h: 1024 },
]) {
  test.describe(`fly mode on touch ${vp.w}×${vp.h}`, () => {
    test.use({
      viewport: { width: vp.w, height: vp.h },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
      userAgent: devices['Pixel 7'].userAgent,
    });

    test('▲▼ are reachable and overlap nothing; no Jump', async ({ page }) => {
      await page.goto('/?quality=low&intro=0&tutorial=0&sound=0');
      await waitReady(page);
      await page
        .locator('.mode-btns')
        .getByRole('button', { name: /fly|drone/i })
        .tap();
      const up = page.getByRole('button', { name: 'Up', exact: true });
      const down = page.getByRole('button', { name: 'Down', exact: true });
      await expect(up).toBeVisible();
      await expect(down).toBeVisible();
      await expect(page.getByRole('button', { name: 'Jump' })).toHaveCount(0);
      const mine = [(await boxOf('up', up))!, (await boxOf('down', down))!];
      const others = (await hudBoxes(page)).filter((b) => b.name !== 'jump');
      for (const b of mine) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(vp.w);
        expect(b.y + b.h).toBeLessThanOrEqual(vp.h);
        for (const o of others) expect(overlap(b, o), `${b.name} × ${o.name}`).toBe(false);
        const hit = await page.evaluate(
          ([x, y]) =>
            document.elementFromPoint(x!, y!)?.closest('button')?.getAttribute('aria-label') ??
            null,
          [b.x + b.w / 2, b.y + b.h / 2],
        );
        expect(hit, `${b.name} is covered`).toBe(b.name === 'up' ? 'Up' : 'Down');
      }
      await page.screenshot({ path: `docs/screenshots/layout-${vp.w}x${vp.h}-fly.png` });
    });
  });
}
