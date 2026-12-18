// Bike-mode step-free routing in the LIVE app (dev server: it imports the app's modules to read state).
//
//   export PATH="/c/Program Files/nodejs:$PATH"
//   npx vite --port 4413 --strictPort            # another shell; open it once so deps are optimised
//   node scripts/bike-route-check.mjs --base=http://localhost:4413 [--headed=1]
//
// For destinations whose walking route from the spawn uses steps: press B (real key) → the route is
// re-planned without steps, the card's step-free toggle shows on + locked ("always on by bike"), the
// time says "by bike"; press B again → the original walking route. Then Go, B while under way:
// one re-plan, no reroute spam for 5 s, and getting off restores the walking route.
// Prints one JSON line per check; exit code 1 if any fails. Muted, sound=0, headless by default.
import { chromium } from '@playwright/test';

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const base = arg('base', 'http://localhost:4413');
const headed = arg('headed', '0') === '1';
const dests = arg('to', 'SCL,CLH,LAS').split(',');
const COMMON = 'intro=0&tutorial=0&quality=low&time=12:00&sound=0';

const browser = await chromium.launch({
  channel: 'chrome',
  headless: !headed,
  args: [
    '--mute-audio',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
});
const page = await browser.newPage({ viewport: { width: 1000, height: 650 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
let failed = false;
const report = (name, ok, data) => {
  if (!ok) failed = true;
  console.log(JSON.stringify({ check: name, ok, ...data }));
};

async function until(fn, arg, timeout = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn, arg).catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

/** Route + mode + card state as the app sees it. */
const snap = () =>
  page.evaluate(async () => {
    const rs = (await import('/src/route/routeStore.ts')).useRouteStore.getState();
    const ms = (await import('/src/modes/modeStore.ts')).useModeStore.getState();
    const { routeRuntime } = await import('/src/route/runtime.ts');
    const box = document.querySelector('.nav-toggle input');
    return {
      mode: ms.mode,
      status: rs.status,
      started: rs.started,
      length: rs.route ? Math.round(rs.route.length) : null,
      first: rs.route ? rs.route.polyline[0].map((v) => +v.toFixed(1)) : null,
      polyKey: rs.route ? rs.route.polyline.map((p) => p.join(',')).join(';') : null,
      steps: rs.route ? rs.route.steps.filter((s) => s.kind === 'steps').length : null,
      stepFree: rs.stepFree,
      plannedStepFree: rs.plannedStepFree,
      version: routeRuntime.routeVersion,
      toggle: box ? { checked: box.checked, disabled: box.disabled } : null,
      card: document.querySelector('.nav-card .nav-toggle')?.textContent ?? null,
      sub: document.querySelector('.nav-card .nav-card-sub')?.textContent ?? null,
    };
  });

async function pressB() {
  // Keys go to the game when nothing editable has focus.
  await page.evaluate(
    () => document.activeElement instanceof HTMLElement && document.activeElement.blur(),
  );
  await page.keyboard.press('b');
  await page.waitForTimeout(400);
}

for (const code of dests) {
  await page.goto(`${base}/?to=${code}&${COMMON}`);
  const ok = await until(async () => {
    const rs = (await import('/src/route/routeStore.ts')).useRouteStore.getState();
    return rs.status === 'navigating';
  });
  if (!ok) {
    report(`${code}:load`, false, {});
    continue;
  }
  await page.waitForTimeout(800);
  const walk = await snap();
  report(`${code}:walk-has-steps`, walk.steps > 0 && walk.toggle?.checked === false, {
    steps: walk.steps,
    length: walk.length,
    toggle: walk.toggle,
  });

  await pressB();
  const bike = await snap();
  report(
    `${code}:bike-step-free`,
    bike.mode === 'bike' &&
      bike.steps === 0 &&
      bike.polyKey !== walk.polyKey &&
      bike.version === walk.version + 1 &&
      bike.toggle?.checked === true &&
      bike.toggle?.disabled === true &&
      /always on by bike/.test(bike.card ?? '') &&
      /by bike/.test(bike.sub ?? '') &&
      bike.stepFree === false,
    {
      mode: bike.mode,
      steps: bike.steps,
      length: bike.length,
      replans: bike.version - walk.version,
      toggle: bike.toggle,
      card: bike.card,
      sub: bike.sub,
    },
  );

  await pressB();
  const back = await snap();
  report(
    `${code}:walk-again`,
    back.mode === 'walk' &&
      back.polyKey === walk.polyKey &&
      back.toggle?.checked === false &&
      back.toggle?.disabled === false,
    { mode: back.mode, steps: back.steps, length: back.length, toggle: back.toggle },
  );
}

// Under way: Go, then mount. One re-plan from the player, then no reroutes for 5 s standing still.
{
  const code = dests[0];
  await page.goto(`${base}/?to=${code}&${COMMON}`);
  await until(async () => {
    const rs = (await import('/src/route/routeStore.ts')).useRouteStore.getState();
    return rs.status === 'navigating';
  });
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /^Go$/ }).click();
  await page.waitForTimeout(500);
  const go = await snap();
  await pressB();
  const mounted = await snap();
  await page.waitForTimeout(5000);
  const later = await snap();
  report(
    `${code}:started-bike`,
    go.started &&
      mounted.started &&
      mounted.mode === 'bike' &&
      mounted.steps === 0 &&
      mounted.version === go.version + 1 &&
      later.version === mounted.version &&
      true,
    {
      steps: [go.steps, mounted.steps],
      replans: mounted.version - go.version,
      rerouteIn5s: later.version - mounted.version,
      hud: await page
        .locator('.nav-hud')
        .textContent()
        .catch(() => null),
    },
  );
  await pressB();
  const off = await snap();
  report(`${code}:started-walk-again`, off.mode === 'walk' && off.steps > 0 && off.started, {
    steps: off.steps,
    replans: off.version - later.version,
  });
}

report('no-page-errors', errors.length === 0, { errors });
await browser.close();
process.exit(failed ? 1 : 0);
