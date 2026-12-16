import { expect, open, test } from './fixtures';

test('B toggles bike, V toggles fly, Esc exits fly', async ({ page }) => {
  await open(page);
  const bike = page.getByRole('button', { name: /bike/i });
  const fly = page.getByRole('button', { name: /drone/i });
  await expect(bike).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('b');
  await expect(bike).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('b');
  await expect(bike).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('v');
  await expect(fly).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(fly).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('v');
  await expect(fly).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('v');
  await expect(fly).toHaveAttribute('aria-pressed', 'false');

  // buttons work too
  await bike.click();
  await expect(bike).toHaveAttribute('aria-pressed', 'true');
  await fly.click();
  await expect(fly).toHaveAttribute('aria-pressed', 'true');
  await expect(bike).toHaveAttribute('aria-pressed', 'false'); // modes are exclusive
});

test('Q is "descend" while flying, so it does not open quests', async ({ page }) => {
  await open(page);
  await page.keyboard.press('v');
  await page.keyboard.press('q');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
