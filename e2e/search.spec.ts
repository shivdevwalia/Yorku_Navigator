import { dialog, expect, open, searchBox, test } from './fixtures';

test('room search: "CLH 110" is the top suggestion and puts the room on the card', async ({
  page,
}) => {
  await open(page);
  await searchBox(page).fill('CLH 110');
  const first = page.getByRole('option').first();
  await expect(first).toContainText('CLH 110');
  await expect(first).toContainText(/Curtis Lecture Halls · Floor ~1/);
  await searchBox(page).press('Enter');
  const card = page.locator('.nav-card');
  await expect(card.locator('h2')).toContainText(/Curtis/i);
  await expect(card.locator('.nav-card-room')).toContainText('110');
});

test('empty search box suggests useful places; aliases find buildings', async ({ page }) => {
  await open(page);
  await searchBox(page).click();
  const options = page.getByRole('option');
  await expect(options.first()).toContainText('Vari Hall');
  await expect(options.nth(1)).toContainText('Scott Library');
  await searchBox(page).fill('Bookstore');
  await expect(options.first()).toContainText('York Lanes');
  await searchBox(page).fill('STC');
  await expect(options).toHaveCount(1);
});

test('clicking the search icon focuses the input (MOB-04)', async ({ page }) => {
  await open(page);
  await page.locator('.nav-search-icon').click();
  await expect(searchBox(page)).toBeFocused();
});

test('class form: Esc closes only the form; C reopens without typing', async ({ page }) => {
  await open(page);
  await page.keyboard.press('c');
  const panel = dialog(page, 'My classes');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: '+ Add class' }).click();
  const course = panel.getByLabel('Course');
  await expect(course).toBeFocused();
  await expect(panel.getByText('Add a course name.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeVisible();
  await expect(course).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  // Closed mid-form: reopening with C shows the list and types nothing.
  await page.keyboard.press('c');
  await panel.getByRole('button', { name: '+ Add class' }).click();
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('c');
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Course')).toHaveCount(0);
});
