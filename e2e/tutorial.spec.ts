import { dialog, expect, shot, test, waitReady } from './fixtures';

test('tutorial: 3 steps, Next / Back / Skip', async ({ page }) => {
  await page.goto('/?quality=low&intro=0&tutorial=1');
  await waitReady(page);
  const tour = dialog(page, 'Quick tour');
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await expect(tour).toContainText('Step 1 of 3');
  await shot(page, 'desktop-tutorial');

  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText('Step 2 of 3');
  await tour.getByRole('button', { name: 'Back' }).click();
  await expect(tour).toContainText('Step 1 of 3');
  await tour.getByRole('button', { name: 'Next' }).click();
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText('Step 3 of 3');
  await tour.getByRole('button', { name: "Let's go" }).click();
  await expect(tour).toHaveCount(0);

  // Skip from step 1 via the help sheet's replay
  await page.keyboard.press('h');
  await dialog(page, 'Help and controls').getByRole('button', { name: /tutorial/i }).click();
  await expect(tour).toContainText('Step 1 of 3');
  await tour.getByRole('button', { name: 'Skip' }).click();
  await expect(tour).toHaveCount(0);
});

test('tutorial arrow keys and Esc work', async ({ page }) => {
  await page.goto('/?quality=low&intro=0&tutorial=1');
  await waitReady(page);
  const tour = dialog(page, 'Quick tour');
  await expect(tour).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('ArrowRight');
  await expect(tour).toContainText('Step 2 of 3');
  await page.keyboard.press('ArrowLeft');
  await expect(tour).toContainText('Step 1 of 3');
  await page.keyboard.press('Escape');
  await expect(tour).toHaveCount(0);
});
