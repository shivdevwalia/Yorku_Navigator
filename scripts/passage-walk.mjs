// Walks the real player controller through the Founders archway (OSM w1133817464) in the LIVE dev app
// and screenshots it from both sides. Needs the Vite dev server (imports the app's modules):
//
//   npx vite --port 4412 --strictPort       # in another shell
//   node scripts/passage-walk.mjs --base=http://localhost:4412 [--headed=1] [--out=docs/screenshots]
//
// Prints one JSON line: passed through, max depth inside a wall (must be 0), how far the follow camera pulled
// in under the lintel (character opacity, 1 = not at all). Exit code 1 if it did not walk through.
import { chromium } from '@playwright/test';

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const base = arg('base', 'http://localhost:4412');
const headed = arg('headed', '0') === '1';
const out = arg('out', 'docs/screenshots');
const COMMON = 'intro=0&tutorial=0&quality=low&time=12:00&sound=0';
// Founders archway centre line (west end, east end), local metres.
const W = { x: -159.35, z: -245.66 };
const E = { x: -152.67, z: -247.75 };

const browser = await chromium.launch({
  channel: process.env.CI ? undefined : 'chrome',
  headless: !headed,
  args: [
    '--mute-audio',
    ...(headed ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : []),
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
});
const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
try {
  await page.goto(`${base}/?${COMMON}`);
  // Poll (page.waitForFunction does not await an async predicate).
  const until = async (fn) => {
    for (let k = 0; k < 600; k++) {
      if (await page.evaluate(fn).catch(() => false)) return;
      await page.waitForTimeout(300);
    }
    throw new Error('timed out waiting for the app');
  };
  await until(
    async () => (await import('/src/world/worldStore.ts')).useWorldStore.getState().rendered,
  );
  await until(async () => !!(await import('/src/route/routeStore.ts')).getNavContext());
  await page.waitForTimeout(1500);
  const len = Math.hypot(E.x - W.x, E.z - W.z);
  const u = { x: (E.x - W.x) / len, z: (E.z - W.z) / len };
  /** Stand `d` m beyond one end of the archway, facing it, and let the camera settle. */
  const standAt = async (from, sign, d) => {
    await page.evaluate(
      async ({ x, z, heading }) => {
        const { teleportFacing } = await import('/src/route/routeStore.ts');
        teleportFacing({ x, z, heading });
      },
      {
        x: from.x + sign * u.x * d,
        z: from.z + sign * u.z * d,
        heading: Math.atan2(-sign * u.x, -sign * u.z),
      },
    );
    await page.waitForTimeout(2500);
  };
  await standAt(E, 1, 9);
  await page.screenshot({ path: `${out}/passage-founders-east.png` });
  await standAt(W, -1, 9);
  await page.screenshot({ path: `${out}/passage-founders-west.png` });

  // Walk west -> east through it with the real controller (W held; camera-relative forward).
  await standAt(W, -1, 6);
  const walk = page.evaluate(
    async ({ W, E, u, len }) => {
      const ps = await import('/src/player/playerStore.ts');
      const { input } = await import('/src/player/input.ts');
      const { cameraState } = await import('/src/player/cameraState.ts');
      const rs = await import('/src/route/routeStore.ts');
      const ctx = rs.getNavContext();
      const ws = await import('/src/world/worldStore.ts');
      const b = ws.useWorldStore.getState().data.buildings.find((q) => q.id === 'w856162986');
      const clearY = b.base + b.passages[0].clear;
      let maxDepth = 0;
      let minAlong = Infinity;
      let maxAlong = -Infinity;
      let maxOff = 0;
      let minOpacity = 1;
      let camUnder = 0;
      const t0 = performance.now();
      return await new Promise((resolve) => {
        const step = () => {
          const p = ps.usePlayerStore.getState().position;
          const along = (p.x - W.x) * u.x + (p.z - W.z) * u.z;
          const off = -(p.x - W.x) * u.z + (p.z - W.z) * u.x;
          if (along > 0 && along < len) maxOff = Math.max(maxOff, Math.abs(off));
          minAlong = Math.min(minAlong, along);
          maxAlong = Math.max(maxAlong, along);
          maxDepth = Math.max(maxDepth, ctx.solids.depth(p.x, p.z));
          // While the player is under the lintel: how far the camera had to pull in (1 = not at all).
          if (along > 0 && along < len) {
            camUnder++;
            minOpacity = Math.min(minOpacity, cameraState.characterOpacity);
          }
          // Steer at a point 3 m ahead on the centre line.
          const goal = Math.min(len + 8, along + 3);
          const tx = W.x + u.x * goal;
          const tz = W.z + u.z * goal;
          const a = Math.atan2(
            Math.sin(Math.atan2(tx - p.x, tz - p.z) - (cameraState.yaw - Math.PI)),
            Math.cos(Math.atan2(tx - p.x, tz - p.z) - (cameraState.yaw - Math.PI)),
          );
          input.moveX = -Math.sin(a);
          input.moveY = Math.cos(a);
          const s = (performance.now() - t0) / 1000;
          if (along > len + 6 || s > 40) {
            input.moveX = 0;
            input.moveY = 0;
            resolve({
              passedThrough: minAlong < 0 && maxAlong > len,
              seconds: Math.round(s),
              maxOffCentre: +maxOff.toFixed(2),
              maxDepthInWall: +maxDepth.toFixed(2),
              framesUnderLintel: camUnder,
              minCharacterOpacity: +minOpacity.toFixed(2),
              clearAboveBase: b.passages[0].clear,
              clearAboveFloor: +(
                clearY -
                ws.useWorldStore.getState().data.terrain.heightAt((W.x + E.x) / 2, (W.z + E.z) / 2)
              ).toFixed(2),
            });
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    },
    { W, E, u, len },
  );
  // Mid-passage shot, taken while the walk runs.
  for (let k = 0; k < 200; k++) {
    const along = await page.evaluate(
      async ({ W, u }) => {
        const p = (await import('/src/player/playerStore.ts')).usePlayerStore.getState().position;
        return (p.x - W.x) * u.x + (p.z - W.z) * u.z;
      },
      { W, u },
    );
    if (along > len * 0.6) {
      await page.screenshot({ path: `${out}/passage-founders-inside.png` });
      break;
    }
    await page.waitForTimeout(100);
  }
  const r = await walk;
  await page.waitForTimeout(300);
  console.log(JSON.stringify({ check: 'founders archway walk', ...r, errors }));
  process.exitCode = r.passedThrough && r.maxDepthInWall === 0 && errors.length === 0 ? 0 : 1;
} finally {
  await browser.close();
}
