import { expect, open, searchBox, shot, test } from './fixtures';

test('search Vari Hall → Go → route active, turn HUD and live region have text', async ({
  page,
}) => {
  // The player spawns next to Vari Hall, so start from the library to get a real route.
  await open(page, 'from=Scott%20Library');
  await searchBox(page).fill('Vari Hall');
  await expect(page.getByRole('option').first()).toContainText(/Vari Hall/i);
  await searchBox(page).press('Enter');

  const card = page.locator('.nav-card');
  await expect(card).toContainText(/Vari Hall/i);
  await expect(card).toContainText(/\d/); // distance / time summary
  await shot(page, 'desktop-destination-card');
  await card.getByRole('button', { name: /^Go/ }).click();

  const hud = page.getByRole('region', { name: 'Navigation' });
  await expect(hud).toBeVisible();
  await expect(hud.locator('.nav-hud-instruction')).not.toHaveText('');
  const live = hud.getByRole('status');
  await expect(live).not.toHaveText('');
  await expect(live).toHaveAttribute('aria-live', 'polite');
  await shot(page, 'desktop-route-hud');

  // (Software WebGL runs at ~2 fps with a clamped frame step, so the player barely moves here: the
  // HUD text staying valid while holding W is checked, but a changing distance cannot be asserted.)
  await page.keyboard.down('w');
  await page.waitForTimeout(3000);
  await page.keyboard.up('w');
  await expect(hud.locator('.nav-hud-instruction')).not.toHaveText('');
  await expect(live).not.toHaveText('');

  await page.getByRole('button', { name: 'End navigation' }).click();
  await expect(hud).toBeHidden();
});

test('deep link ?to=VH (from elsewhere) shows the destination card', async ({ page }) => {
  await open(page, 'to=VH&from=Scott%20Library');
  const card = page.locator('.nav-card');
  await expect(card.locator('h2')).toContainText(/Vari Hall/i);
  await expect(card).toContainText(/\d+ ?(m|km|min)/);
  await expect(card.getByRole('button', { name: /^Go/ })).toBeVisible();
});

test('deep link ?to=VH while already at Vari Hall (default spawn): you are here, then arrival', async ({
  page,
}) => {
  await open(page, 'to=VH');
  // No instant confetti (NAV-05/GAME-09): the card says so, and "I'm here" completes the visit.
  const card = page.locator('.nav-card');
  await expect(card).toContainText(/You're here/i);
  await card.getByRole('button', { name: "I'm here" }).click();
  await expect(page.getByRole('status').filter({ hasText: /arrived at Vari Hall/i })).toBeVisible();
});

test('deep link ?class=CLH 110 shows the room on the card', async ({ page }) => {
  await open(page, 'class=CLH%20110');
  const card = page.locator('.nav-card');
  await expect(card.locator('h2')).toContainText(/Curtis/i);
  await expect(card.locator('.nav-card-room')).toContainText('110');
});

test('typing in search does not trigger hotkeys', async ({ page }) => {
  await open(page);
  await searchBox(page).click();
  await page.keyboard.type('cqph,bv');
  await expect(searchBox(page)).toHaveValue('cqph,bv');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /bike/i })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByRole('button', { name: /drone/i })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
