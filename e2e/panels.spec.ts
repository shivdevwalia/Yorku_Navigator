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
    test(`${p.name}: opens with "${p.key}" and with its button, closes with Esc`, async ({ page }) => {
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
});
