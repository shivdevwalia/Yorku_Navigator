import type { Locator, Page } from '@playwright/test';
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

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const dronePose = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as { __yorkuDrone: Pose & { active: boolean } }).__yorkuDrone;
    return { x: d.x, y: d.y, z: d.z, yaw: d.yaw };
  });

/** Resolve after `n` more animation frames have been drawn. */
const frames = (page: Page, n: number) =>
  page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let k = 0;
        const tick = () => (++k > n ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );

/**
 * Hold a key (real key events) for `n` drawn frames and return how far the drone moved: forward and
 * right along its own level heading (forward on the ground = (−sin yaw, −cos yaw)), and up. Counted
 * in frames, not milliseconds: headless software WebGL draws only a few frames a second, and each
 * frame simulates at most 0.25 s, so a fixed wait could span no frame at all.
 */
async function hold(page: Page, key: string, n = 3) {
  const a = await dronePose(page);
  await page.keyboard.down(key);
  await frames(page, n);
  await page.keyboard.up(key);
  await frames(page, 1);
  const b = await dronePose(page);
  const fx = -Math.sin(a.yaw);
  const fz = -Math.cos(a.yaw);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return { fwd: dx * fx + dz * fz, right: dx * -fz + dz * fx, up: b.y - a.y };
}

/**
 * Every fly key moves the drone the right way, level for W/S/A/D and the arrows, and it stays
 * flying. Climbs first so the level moves are in open air above the roofs (flying square into a
 * wall correctly stops), and alternates directions so the drone stays over the same spot.
 */
async function checkFlyKeys(page: Page, fly: Locator, arrowsOnly = false) {
  const level = 0.3; // W/S/A/D and the arrows never change height
  const up = await hold(page, 'Space', 8);
  expect(up.up, 'Space up').toBeGreaterThan(10);
  const checks: [string, 'fwd' | 'right', 1 | -1][] = [
    ['w', 'fwd', 1],
    ['s', 'fwd', -1],
    ['ArrowUp', 'fwd', 1],
    ['ArrowDown', 'fwd', -1],
    ['a', 'right', -1],
    ['d', 'right', 1],
    ['ArrowLeft', 'right', -1],
    ['ArrowRight', 'right', 1],
  ];
  for (const [key, axis, sign] of checks.filter(([k]) => !arrowsOnly || k.startsWith('Arrow'))) {
    const m = await hold(page, key);
    expect(m[axis] * sign, `${key} moves ${axis} ${sign > 0 ? '+' : '−'}`).toBeGreaterThan(1);
    expect(Math.abs(m.up), `${key} keeps the height`).toBeLessThan(level);
  }
  if (arrowsOnly) return;
  // Arrows combine with up / down.
  await page.keyboard.down('Space');
  const climbForward = await hold(page, 'ArrowUp');
  await page.keyboard.up('Space');
  expect(climbForward.fwd).toBeGreaterThan(1);
  expect(climbForward.up).toBeGreaterThan(0.5);
  await page.keyboard.down('q');
  const dropBack = await hold(page, 'ArrowDown');
  await page.keyboard.up('q');
  expect(dropBack.fwd).toBeLessThan(-1);
  expect(dropBack.up).toBeLessThan(-0.5);
  const down = await hold(page, 'q', 5);
  expect(down.up, 'Q down').toBeLessThan(-3);
  await expect(fly).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('fly keys (WASD, all four arrows, Space, Q) move the drone after V or a click on Fly', async ({
  page,
}) => {
  test.setTimeout(300_000);
  // Small viewport: software WebGL draws it several times faster, and the test counts frames.
  await page.setViewportSize({ width: 960, height: 540 });
  await open(page, 'debug');
  const fly = page.getByRole('button', { name: /drone/i });

  // Entered with V.
  await page.keyboard.press('v');
  await expect(fly).toHaveAttribute('aria-pressed', 'true');
  // The key guide is on screen, with the arrows next to WASD and no Ctrl.
  const guide = page.getByRole('group', { name: 'Flying controls' });
  await expect(guide).toBeVisible();
  await expect(guide).toContainText('Forward');
  await expect(guide.locator('kbd', { hasText: '↑' })).toHaveCount(1);
  await expect(guide).not.toContainText('Ctrl');
  await page.waitForTimeout(1200); // launch glide
  await checkFlyKeys(page, fly);

  // Land, then enter by clicking the button: it keeps focus, which must not swallow any key
  // (Space must not press the focused Land button).
  await page.keyboard.press('v');
  await expect(fly).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(1200);
  await fly.click();
  await expect(fly).toHaveAttribute('aria-pressed', 'true');
  await expect(fly).toBeFocused();
  await page.waitForTimeout(1200);
  await checkFlyKeys(page, fly);

  // After clicking other HUD buttons (minimap zoom, help open and closed) the keys still work.
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Help and controls' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(fly).toHaveAttribute('aria-pressed', 'true'); // Esc closed the panel, not the drone
  await checkFlyKeys(page, fly, true);
  await expect(fly).toHaveAttribute('aria-pressed', 'true');
});
