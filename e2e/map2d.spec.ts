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

for (const vp of [
  { w: 360, h: 740 },
  { w: 1280, h: 720 },
]) {
  test(`2D map ${vp.w}×${vp.h}: zoom buttons are ≥44 px, spaced, and clear of the settings gear`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.goto('/?mode=2d');
    await expect(page.getByRole('searchbox', { name: 'To' })).toBeVisible({ timeout: 60_000 });
    const boxes = [];
    for (const name of ['Zoom in', 'Zoom out', 'Reset view', 'Settings']) {
      const b = await page.getByRole('button', { name }).boundingBox();
      expect(b, name).not.toBeNull();
      boxes.push({ name, ...b! });
    }
    const zoom = boxes.slice(0, 3);
    for (const b of zoom) {
      expect(b.width, `${b.name} width`).toBeGreaterThanOrEqual(44);
      expect(b.height, `${b.name} height`).toBeGreaterThanOrEqual(44);
    }
    for (let i = 1; i < zoom.length; i++) {
      expect(zoom[i]!.y - (zoom[i - 1]!.y + zoom[i - 1]!.height), 'gap').toBeGreaterThanOrEqual(8);
    }
    const gear = boxes[3]!;
    for (const b of zoom) {
      const clash =
        Math.min(b.x + b.width, gear.x + gear.width) - Math.max(b.x, gear.x) > 1 &&
        Math.min(b.y + b.height, gear.y + gear.height) - Math.max(b.y, gear.y) > 1;
      expect(clash, `${b.name} overlaps settings`).toBe(false);
    }
    await page.screenshot({ path: `docs/screenshots/layout-2d-${vp.w}x${vp.h}.png` });
  });
}
