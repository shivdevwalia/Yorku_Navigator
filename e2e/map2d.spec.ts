import { expect, test } from './fixtures';

test('2D mode: map renders, route draws, no 3D chunk is requested', async ({ page, problems }) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  await page.goto('/?mode=2d');

  const from = page.getByRole('searchbox', { name: 'From' });
  const to = page.getByRole('searchbox', { name: 'To' });
  await expect(to).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('img', { name: /map/i }).first()).toBeVisible();

  await from.fill('Scott Library');
  await page.getByRole('list', { name: 'From suggestions' }).getByRole('button').first().click();
  await to.fill('Vari Hall');
  await page.getByRole('list', { name: 'To suggestions' }).getByRole('button').first().click();

  await expect(page.getByRole('heading', { name: /Route to/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Turn-by-turn directions' }).getByRole('listitem').first()).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/e2e-desktop-2d.png' });

  expect(requested.filter((u) => /vendor-three|vendor-r3f|GameCanvas|postprocessing/.test(u))).toEqual([]);
  expect(await page.locator('canvas canvas, canvas[data-engine]').count()).toBe(0);
  expect(problems.csp).toEqual([]);
  expect(problems.errors).toEqual([]);
});
