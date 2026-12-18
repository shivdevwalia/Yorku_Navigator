import { dialog, expect, open, test } from './fixtures';

// QA MAP-04: the 2D map reads the same deep link as 3D (the 3D → 2D switch keeps the query string).
test('2D map: ?to= / ?from= deep link shows the route and stays in the URL', async ({
  page,
  problems,
}) => {
  await page.goto('/?mode=2d&to=VH&from=SCL');
  const to = page.getByRole('searchbox', { name: 'To' });
  await expect(to).toHaveValue(/Vari Hall/, { timeout: 60_000 });
  await expect(page.getByRole('searchbox', { name: 'From' })).toHaveValue(/Scott/);
  await expect(page.getByRole('heading', { name: /Route to Vari Hall/ })).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Turn-by-turn directions' }).getByRole('listitem').first(),
  ).toBeVisible();
  const url = new URL(page.url());
  expect(url.searchParams.get('to')).toBe('VH');
  expect(url.searchParams.get('from')).toBe('SCL');
  expect(problems.errors).toEqual([]);
});

// QA MAP-12: feedback for bad input and for start = destination.
test('2D map: no-match message and "already there"', async ({ page }) => {
  await page.goto('/?mode=2d&to=VH&from=VH');
  await expect(page.getByText(/You're already there/)).toBeVisible({ timeout: 60_000 });
  const to = page.getByRole('searchbox', { name: 'To' });
  await to.fill('zzzzqq');
  await to.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: /No building matches/ })).toBeVisible();
});

// QA MOB-02 / MOB-03: on a small phone the "To" suggestions are on top of everything and tappable.
for (const vp of [
  { w: 360, h: 740 },
  { w: 390, h: 520 }, // roughly a phone with the on-screen keyboard open
]) {
  test(`2D map ${vp.w}×${vp.h}: "To" suggestions are visible and on top`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.goto('/?mode=2d');
    const to = page.getByRole('searchbox', { name: 'To' });
    await expect(to).toBeVisible({ timeout: 60_000 });
    await to.fill('ross');
    const list = page.getByRole('list', { name: 'To suggestions' });
    await expect(list).toBeVisible();
    // The header stays on screen and the input is not scrolled away.
    const header = await page.locator('.m2-top').boundingBox();
    expect(header!.y).toBeGreaterThanOrEqual(0);
    const items = list.getByRole('button');
    const n = Math.min(3, await items.count());
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const b = (await items.nth(i).boundingBox())!;
      expect(b.y + b.height, `suggestion ${i} inside the viewport`).toBeLessThanOrEqual(vp.h);
      const onTop = await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.m2-results'),
        [b.x + b.width / 2, b.y + b.height / 2],
      );
      expect(onTop, `suggestion ${i} is not covered`).toBe(true);
    }
    await items.first().click();
    await expect(to).toHaveValue(/Ross/i);
  });
}

// QA MAP-02 / MAP-03 / MOB-15: the full map closes on its own keys, shows the licences, and a
// panel hotkey closes it before opening the panel on top.
test('full map: Esc closes only the map, panel keys close it first, credit shown', async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press('m');
  const map = dialog(page, 'Campus map');
  await expect(map).toBeVisible();
  await expect(map.getByRole('link', { name: 'OpenStreetMap contributors' })).toBeVisible();
  await expect(map.getByText(/City of Toronto/)).toBeVisible();
  await expect(map.getByRole('button', { name: 'Close map' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(map).toHaveCount(0);

  await page.keyboard.press('m');
  await expect(map).toBeVisible();
  await page.keyboard.press('c');
  await expect(map).toHaveCount(0);
  await expect(dialog(page, 'My classes')).toBeVisible();
});
