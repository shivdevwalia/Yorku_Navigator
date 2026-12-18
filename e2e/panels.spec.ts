import { dialog, expect, open, searchBox, shot, test } from './fixtures';

const PANELS = [
  { key: 'c', name: 'My classes', button: /My classes/ },
  { key: 'q', name: 'Quests', button: /Quests/ },
  { key: 'p', name: 'Progress', button: /Progress/ },
  { key: 'h', name: 'Help and controls', button: /Help and controls/ },
  { key: ',', name: 'Settings', button: /^Settings$/ },
];

test.describe('panels', () => {
  test.beforeEach(async ({ page }) => {
    await open(page);
  });

  for (const p of PANELS) {
    test(`${p.name}: opens with "${p.key}" and with its button, closes with Esc`, async ({
      page,
    }) => {
      await page.keyboard.press(p.key);
      await expect(dialog(page, p.name)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog(page, p.name)).toHaveCount(0);

      await page.getByRole('button', { name: p.button }).first().click();
      await expect(dialog(page, p.name)).toBeVisible();
      await shot(page, `desktop-panel-${p.name.split(' ')[0]!.toLowerCase()}`);
      await page.keyboard.press('Escape');
      await expect(dialog(page, p.name)).toHaveCount(0);
    });
  }

  test('About opens from the footer and closes with Esc', async ({ page }) => {
    await page.getByRole('button', { name: 'About', exact: true }).click();
    await expect(dialog(page, /About YorkU Navigator/)).toBeVisible();
    await shot(page, 'desktop-panel-about');
    await page.keyboard.press('Escape');
    await expect(dialog(page, /About/)).toHaveCount(0);
  });

  test('only one panel is open at a time', async ({ page }) => {
    for (const key of ['c', 'q', 'p']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(150);
      await expect(page.getByRole('dialog')).toHaveCount(1);
    }
    await expect(dialog(page, 'Progress')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // help closes the others
    await page.keyboard.press('c');
    await expect(dialog(page, 'My classes')).toBeVisible();
    await page.keyboard.press('h');
    await expect(dialog(page, 'Help and controls')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);

    // settings joins the same rule
    await page.keyboard.press(',');
    await expect(dialog(page, 'Settings')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });

  test('hotkeys are ignored while typing in search', async ({ page }) => {
    await searchBox(page).click();
    await page.keyboard.type('chqp');
    await expect(searchBox(page)).toHaveValue('chqp');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('H closes help again; "," closes settings again (UI-03)', async ({ page }) => {
    await page.keyboard.press('h');
    await expect(dialog(page, 'Help and controls')).toBeVisible();
    await page.keyboard.press('h');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press(',');
    await expect(dialog(page, 'Settings')).toBeVisible();
    await page.keyboard.press(',');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('game hotkeys do nothing behind the Settings dialog (UI-04)', async ({ page }) => {
    const bike = page.locator('.mode-btns').getByRole('button', { name: /bike/i });
    await expect(bike).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press(',');
    await expect(dialog(page, 'Settings')).toBeVisible();
    await page.keyboard.press('b');
    await page.keyboard.press('c');
    await expect(bike).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });

  test('character picker: Esc and outside click close it; it joins the one-panel rule (UI-05)', async ({
    page,
  }) => {
    const toggle = page.locator('.picker-toggle');
    const list = page.locator('.picker-list');
    await toggle.click();
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);

    await toggle.click();
    await expect(list).toBeVisible();
    await page.mouse.click(400, 400);
    await expect(list).toHaveCount(0);

    await toggle.click();
    await page.keyboard.press('c');
    await expect(dialog(page, 'My classes')).toBeVisible();
    await expect(list).toHaveCount(0);
    await toggle.click();
    await expect(list).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // the open list does not cover the settings or help buttons
    for (const name of ['Settings', 'Help and controls']) {
      const b = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      const hit = await page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x!, y!)?.closest('button')?.getAttribute('aria-label'),
        [b.x + b.width / 2, b.y + b.height / 2],
      );
      expect(hit).toBe(name);
    }
  });
});
