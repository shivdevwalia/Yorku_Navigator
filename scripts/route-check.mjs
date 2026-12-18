// Route checks in the LIVE app (real 3D world: walls, props, tree trunks, the real player controller).
// Needs the Vite DEV server (it imports the app's own modules to read its state):
//
//   export PATH="/c/Program Files/nodejs:$PATH"
//   npx vite --port 4412 --strictPort            # in another shell; open it once so deps are optimised
//   node scripts/route-check.mjs --base=http://localhost:4412 [--headed=1] [--only=sim,facing,walk,links,review]
//        [--sim-sample=N]   sim: start from every Nth coded building only (default 1 = all); CI uses a sample
//        [--channel=chrome] browser channel; `bundled` = Playwright's own Chromium (default in CI)
//
// Checks (each prints a JSON line; exit code 1 if any fails):
//   sim     every route between coded buildings (both step modes), started where "Go" puts the player,
//           walked by a simulated player steering 2 m ahead along the ribbon with the game's collision
//           (walls + props + trunks). Fails if any route gets stuck before the arrival radius.
//   facing  after ?to= (spawn), ?from=…&to=… and "Go", the camera faces along the route (±35°).
//   walk    drives the real player controller along two routes (?to=R from the spawn, ?from=SCL&to=VH):
//           must arrive, never stand inside a wall, no reroutes.
//   links   ?to=BSB Teleport lands outside the walls and arrives; ?to=zzzz&from=QQQ shows "Couldn't find"
//           and cleans the URL; ?to=CLH%20110 routes to room 110 of Curtis.
//   review  #43 review fixes: Teleport to DB and TFC (door links along a wall) arrives; flying the drone
//           with a route and a movement key held for 20 s never reroutes; Teleport while flying does
//           not turn the drone view.
// Every URL gets sound=0 and the browser is muted. Headless by default (SwiftShader); --headed=1 uses the GPU.
import { chromium } from '@playwright/test';

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const base = arg('base', 'http://localhost:4412');
const headed = arg('headed', '0') === '1';
const only = new Set(arg('only', 'sim,facing,walk,links,review').split(','));
const simSample = Math.max(1, Number(arg('sim-sample', '1')) || 1);
const channel = arg('channel', process.env.CI ? 'bundled' : 'chrome');
const COMMON = 'intro=0&tutorial=0&quality=low&time=12:00&sound=0';

const browser = await chromium.launch({
  ...(channel === 'bundled' ? {} : { channel }),
  headless: !headed,
  args: [
    '--mute-audio',
    ...(headed ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : []),
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
});
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
let failed = false;
const tStart = Date.now();
let tLast = tStart;
const report = (name, ok, data) => {
  if (!ok) failed = true;
  const now = Date.now();
  console.log(JSON.stringify({ check: name, ok, s: Math.round((now - tLast) / 1000), ...data }));
  tLast = now;
};

/** Polls `fn` in the page until it returns truthy (page.waitForFunction does not await promises). */
async function until(fn, arg, timeout = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn, arg).catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function load(q) {
  await page.goto(`${base}/?${q ? q + '&' : ''}${COMMON}`);
  const ok = await until(
    async () => (await import('/src/world/worldStore.ts')).useWorldStore.getState().rendered,
  );
  if (!ok) throw new Error(`world never rendered for ?${q}`);
  if (/(^|&)(to|class)=/.test(q)) {
    await until(
      async () =>
        (await import('/src/route/routeStore.ts')).useRouteStore.getState().status !== 'idle',
      null,
      15000,
    );
  }
  await page.waitForTimeout(800); // camera settles
}

const callStore = (fn) =>
  page.evaluate(async (fn) => {
    (await import('/src/route/routeStore.ts')).useRouteStore.getState()[fn]();
  }, fn);

/** Camera forward vs the route's direction from the player (what the player sees as "ahead"). */
const facing = () =>
  page.evaluate(async () => {
    const rs = await import('/src/route/routeStore.ts');
    const ps = await import('/src/player/playerStore.ts');
    const { cameraState } = await import('/src/player/cameraState.ts');
    const sp = await import('/src/route/standPoint.ts');
    const r = rs.useRouteStore.getState().route;
    const p = ps.usePlayerStore.getState().position;
    if (!r) return null;
    // Distance along the ribbon nearest the player, then the heading 6 m on from there.
    let best = Infinity;
    let along = 0;
    let acc = 0;
    const pl = r.polyline;
    for (let i = 1; i < pl.length; i++) {
      const [ax, az] = pl[i - 1];
      const [bx, bz] = pl[i];
      const L = Math.hypot(bx - ax, bz - az);
      const t =
        L > 0
          ? Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / (L * L)))
          : 0;
      const d = Math.hypot(ax + (bx - ax) * t - p.x, az + (bz - az) * t - p.z);
      if (d < best) ((best = d), (along = acc + t * L));
      acc += L;
    }
    const want = sp.routeHeading(pl, along);
    const cam = cameraState.yaw - Math.PI;
    const diff = Math.abs(Math.atan2(Math.sin(want - cam), Math.cos(want - cam)));
    return { diffDeg: Math.round((diff * 180) / Math.PI), offRibbon: +best.toFixed(2) };
  });

// ---- sim ---------------------------------------------------------------------------------------
if (only.has('sim')) {
  await load('');
  const r = await page.evaluate(async (simSample) => {
    const rs = await import('/src/route/routeStore.ts');
    const nc = await import('/src/route/navContext.ts');
    const ws = await import('/src/world/worldStore.ts');
    const sp = await import('/src/route/standPoint.ts');
    const { ARRIVAL_RADIUS } = await import('/src/route/tracking.ts');
    const { routableEntrances } = await import('/src/core/route.ts');
    const { PLAYER_RADIUS } = await import('/src/player/movement.ts');
    const ctx = rs.getNavContext();
    const world = ws.useWorldStore.getState().world;
    const isFree = rs.freeSpot();
    const coded = ctx.buildings.filter((b) => b.code);
    const resolve = (a, b) => world.resolveStatic(a, b, PLAYER_RADIUS); // walls + props, not traffic
    function walk(pl, start) {
      const cum = [0];
      for (let i = 1; i < pl.length; i++)
        cum.push(cum[i - 1] + Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]));
      const total = cum[cum.length - 1];
      const end = { x: pl[pl.length - 1][0], z: pl[pl.length - 1][1] };
      const at = (d) => {
        d = Math.max(0, Math.min(total, d));
        let i = 1;
        while (i < pl.length - 1 && cum[i] < d) i++;
        const t = (d - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
        return {
          x: pl[i - 1][0] + (pl[i][0] - pl[i - 1][0]) * t,
          z: pl[i - 1][1] + (pl[i][1] - pl[i - 1][1]) * t,
        };
      };
      let p = resolve(start, start);
      let along = 0;
      let best = 0;
      let since = 0;
      const maxSteps = Math.ceil((total / 0.25) * 3) + 200;
      for (let s = 0; s < maxSteps; s++) {
        if (Math.hypot(p.x - end.x, p.z - end.z) <= ARRIVAL_RADIUS) return null; // arrived
        let bd = Infinity;
        for (let d = Math.max(0, along - 3); d <= Math.min(total, along + 6); d += 0.25) {
          const q = at(d);
          const dd = Math.hypot(q.x - p.x, q.z - p.z);
          if (dd < bd) ((bd = dd), (along = d));
        }
        if (along > best + 0.05) ((best = along), (since = 0));
        else if (++since > 60) return { x: p.x, z: p.z, along, total };
        const t = at(along + 2);
        const L = Math.hypot(t.x - p.x, t.z - p.z) || 1;
        p = resolve(p, { x: p.x + ((t.x - p.x) / L) * 0.25, z: p.z + ((t.z - p.z) / L) * 0.25 });
      }
      return { x: p.x, z: p.z, along, total };
    }
    let routes = 0;
    const stuck = [];
    for (const [ai, a] of coded.entries()) {
      if (ai % simSample !== 0) continue;
      const door = routableEntrances(a.entrances)[0];
      if (!door) continue;
      for (const b of coded) {
        if (a === b) continue;
        for (const stepFree of [false, true]) {
          const plan = nc.planToBuilding(ctx, { x: door.x, z: door.z }, b, { stepFree });
          if (!plan.ok) continue;
          routes++;
          const start = sp.startStandPoint(plan.polyline, isFree); // where "Go" puts the player
          const w = walk(plan.polyline, start);
          if (w)
            stuck.push(
              `${a.code}->${b.code}${stepFree ? ' (step-free)' : ''} at (${w.x.toFixed(1)}, ${w.z.toFixed(1)}) ${Math.round(w.along)}/${Math.round(w.total)} m`,
            );
        }
      }
    }
    return { routes, stuck: stuck.length, examples: stuck.slice(0, 15) };
  }, simSample);
  report('sim', r.stuck === 0, r);
}

// ---- facing ------------------------------------------------------------------------------------
if (only.has('facing')) {
  const rows = [];
  for (const q of ['to=R', 'to=SCL', 'from=SCL&to=VH', 'from=CLH&to=DB', 'from=LAS&to=R']) {
    await load(q);
    const before = await facing();
    await callStore('start');
    await page.waitForTimeout(1500);
    const afterGo = await facing();
    rows.push({ q, before, afterGo });
  }
  const ok = rows.every(
    (r) => r.before && r.afterGo && r.before.diffDeg <= 35 && r.afterGo.diffDeg <= 35,
  );
  report('facing', ok, { rows });
}

// ---- walk --------------------------------------------------------------------------------------
const drive = (maxSeconds) =>
  page.evaluate(async (maxSeconds) => {
    const rs = await import('/src/route/routeStore.ts');
    const ps = await import('/src/player/playerStore.ts');
    const { input } = await import('/src/player/input.ts');
    const { cameraState } = await import('/src/player/cameraState.ts');
    const { routeRuntime } = await import('/src/route/runtime.ts');
    const ctx = rs.getNavContext();
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const t0 = performance.now();
    const v0 = routeRuntime.routeVersion;
    let maxDepth = 0;
    let frames = 0;
    let steering = true;
    // Steer like a player following the ribbon: project onto it, aim 3 m further along.
    const steer = () => {
      if (!steering) return;
      frames++;
      const s = rs.useRouteStore.getState();
      const p = ps.usePlayerStore.getState().position;
      maxDepth = Math.max(maxDepth, ctx.solids.depth(p.x, p.z));
      if (s.route) {
        const pl = s.route.polyline;
        let bestD = Infinity;
        let along = 0;
        let acc = 0;
        const segs = [];
        for (let i = 1; i < pl.length; i++) {
          const [ax, az] = pl[i - 1];
          const [bx, bz] = pl[i];
          const L = Math.hypot(bx - ax, bz - az);
          segs.push([ax, az, bx, bz, L, acc]);
          const t =
            L > 0
              ? Math.max(
                  0,
                  Math.min(1, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / (L * L)),
                )
              : 0;
          const d = Math.hypot(ax + (bx - ax) * t - p.x, az + (bz - az) * t - p.z);
          if (d < bestD) ((bestD = d), (along = acc + t * L));
          acc += L;
        }
        const goal = Math.min(acc, along + 3);
        let [tx, tz] = pl[pl.length - 1];
        for (const [ax, az, bx, bz, L, a0] of segs) {
          if (goal <= a0 + L) {
            const t = L > 0 ? (goal - a0) / L : 0;
            tx = ax + (bx - ax) * t;
            tz = az + (bz - az) * t;
            break;
          }
        }
        const a = wrap(Math.atan2(tx - p.x, tz - p.z) - (cameraState.yaw - Math.PI));
        input.moveX = -Math.sin(a);
        input.moveY = Math.cos(a);
        input.run = false;
      }
      requestAnimationFrame(steer);
    };
    requestAnimationFrame(steer);
    return await new Promise((resolve) => {
      const id = setInterval(() => {
        const s = rs.useRouteStore.getState();
        const elapsed = (performance.now() - t0) / 1000;
        if (s.status === 'arrived' || elapsed > maxSeconds || !s.route) {
          clearInterval(id);
          steering = false;
          input.moveX = 0;
          input.moveY = 0;
          resolve({
            status: s.status,
            seconds: Math.round(elapsed),
            routeLength: Math.round(s.route?.length ?? 0),
            maxDepthInWall: +maxDepth.toFixed(2),
            reroutes: routeRuntime.routeVersion - v0,
            fps: Math.round(frames / elapsed),
          });
        }
      }, 100);
    });
  }, maxSeconds);

if (only.has('walk')) {
  for (const q of ['to=R', 'from=SCL&to=VH']) {
    await load(q);
    await callStore('start');
    await page.waitForTimeout(800);
    const r = await drive(300);
    report(`walk ${q}`, r.status === 'arrived' && r.maxDepthInWall === 0 && r.reroutes === 0, r);
  }
}

// ---- links -------------------------------------------------------------------------------------
if (only.has('links')) {
  await load('to=BSB');
  await callStore('teleportToDestination');
  await page.waitForTimeout(1500);
  const tp = await page.evaluate(async () => {
    const rs = await import('/src/route/routeStore.ts');
    const ps = await import('/src/player/playerStore.ts');
    const p = ps.usePlayerStore.getState().position;
    const ctx = rs.getNavContext();
    return {
      status: rs.useRouteStore.getState().status,
      depth: ctx.solids.depth(p.x, p.z),
      clearance: +ctx.solids.clearance(p.x, p.z, 3).toFixed(2),
    };
  });
  report('teleport ?to=BSB', tp.status === 'arrived' && tp.depth === 0, tp);

  for (const q of ['to=zzzz&from=QQQ', 'to=CLH%20110']) {
    await page.goto(`${base}/?${q}&${COMMON}`);
    let seen = null;
    const t0 = Date.now();
    while (!seen && Date.now() - t0 < 120000) {
      await new Promise((r) => setTimeout(r, 100)); // the notice hides itself after 4 s: poll fast
      seen = await page
        .evaluate(async () => {
          const ms = await import('/src/modes/modeStore.ts');
          const rs = await import('/src/route/routeStore.ts');
          const d = rs.useRouteStore.getState().destination;
          const notice = ms.useModeStore.getState().notice;
          if (!notice && !d) return null;
          return { notice, url: location.search, dest: d && `${d.code} room ${d.room ?? '-'}` };
        })
        .catch(() => null);
    }
    const ok = q.startsWith('to=zzzz')
      ? !!seen?.notice?.includes('zzzz') &&
        !!seen.notice.includes('QQQ') &&
        !/zzzz|QQQ/.test(seen.url)
      : seen?.dest === 'CLH room 110';
    report(`link ?${q}`, ok, seen ?? {});
  }
}

// ---- review ------------------------------------------------------------------------------------
if (only.has('review')) {
  for (const code of ['DB', 'TFC']) {
    await load(`to=${code}`);
    await callStore('teleportToDestination');
    await page.waitForTimeout(1500);
    const r = await page.evaluate(async () => {
      const rs = await import('/src/route/routeStore.ts');
      const ps = await import('/src/player/playerStore.ts');
      const s = rs.useRouteStore.getState();
      const p = ps.usePlayerStore.getState().position;
      const end = s.route?.polyline.at(-1);
      return {
        status: s.status,
        fromDoor: end ? +Math.hypot(p.x - end[0], p.z - end[1]).toFixed(1) : null,
        depth: rs.getNavContext().solids.depth(p.x, p.z),
      };
    });
    report(`teleport ?to=${code}`, r.status === 'arrived' && r.depth === 0, r);
  }

  // Fly with a route, holding W for 20 s: the character stands still, which must not count as stuck.
  await load('to=SCL');
  await callStore('start');
  await page.waitForTimeout(500);
  const fly = await page.evaluate(async () => {
    const ms = await import('/src/modes/modeStore.ts');
    const { input } = await import('/src/player/input.ts');
    const { routeRuntime } = await import('/src/route/runtime.ts');
    const { drone } = await import('/src/modes/droneRuntime.ts');
    ms.useModeStore.getState().dispatch('toggleFly');
    await new Promise((r) => setTimeout(r, 1500));
    const v0 = routeRuntime.routeVersion;
    const keys = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ];
    for (let i = 0; i < 20; i++) {
      [input.moveX, input.moveY] = keys[i % 4];
      await new Promise((r) => setTimeout(r, 1000));
    }
    input.moveX = 0;
    input.moveY = 0;
    return {
      mode: ms.useModeStore.getState().mode,
      droneActive: drone.active,
      reroutes: routeRuntime.routeVersion - v0,
    };
  });
  report(
    'fly 20 s with keys: no reroute',
    fly.mode === 'fly' && fly.droneActive && fly.reroutes === 0,
    fly,
  );

  // Still flying: Teleport must not swing the drone view.
  const tpFly = await page.evaluate(async () => {
    const rs = await import('/src/route/routeStore.ts');
    const ms = await import('/src/modes/modeStore.ts');
    const { drone } = await import('/src/modes/droneRuntime.ts');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(1000);
    const y0 = drone.yaw;
    rs.useRouteStore.getState().teleportToDestination();
    await wait(1500);
    const y1 = drone.yaw;
    const jump = Math.abs(Math.atan2(Math.sin(y1 - y0), Math.cos(y1 - y0)));
    ms.useModeStore.getState().dispatch('exitFly');
    await wait(2500);
    return {
      yawJumpDeg: +((jump * 180) / Math.PI).toFixed(1),
      statusAfterLanding: rs.useRouteStore.getState().status,
    };
  });
  report('teleport while flying: no drone yaw jump', tpFly.yawJumpDeg < 2, tpFly);
}

report('page errors', errors.length === 0, { errors });
console.log(JSON.stringify({ total_s: Math.round((Date.now() - tStart) / 1000), failed }));
await browser.close();
process.exit(failed ? 1 : 0);
