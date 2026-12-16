import { open, searchBox, test } from './fixtures';
test('dbg walk', async ({ page }) => {
  await open(page, 'from=Scott%20Library&debug=1');
  await searchBox(page).fill('Vari Hall');
  await searchBox(page).press('Enter');
  await page.locator('.nav-card').getByRole('button', { name: /^Go/ }).click();
  await page.keyboard.down('Shift');
  await page.keyboard.down('w');
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(4000);
    console.log(i, await page.locator('.nav-hud-instruction').innerText(), '|', await page.locator('.nav-hud-sub').innerText(), '|', (await page.locator('.debug, [class*=debug]').allInnerTexts()).join(' ').slice(0, 150));
  }
  await page.screenshot({ path: 'test-results/dbg.png' });
});
