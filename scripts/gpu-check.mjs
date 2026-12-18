// Real-GPU render check: opens the app in a HEADED system Chrome/Edge (D3D11 via ANGLE, the same path a
// normal user's browser takes), waits for the world, and reports WebGL context loss, console errors/warnings,
// frame pacing, renderer stats and whether the 3D canvas is actually showing something (not black).
// The e2e suite runs on headless SwiftShader, which hides real-GPU-only failures; run this one by hand.
//
//   export PATH="/c/Program Files/nodejs:$PATH"
//   npm run build && node e2e/server.mjs   (E2E_PORT=4521)       # or any static server of dist/
//   node scripts/gpu-check.mjs --base=http://localhost:4521 --name=day-high \
//        --query="quality=high&time=12:00" [--channel=chrome|msedge] [--seconds=10] [--out=docs/screenshots]
//
// Options: --toggle=1 (switch quality at runtime), --losectx=1 (force context loss + restore), --timeline=N (sample the
// canvas every N s), --keys=o (press keys after load), --uncapped=1 (no vsync: measures real GPU cost), --walk=1. Every URL gets sound=0 and the browser is muted.
// Exit code 1 when the canvas is black, the context was lost, or an error was logged.
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const base = arg('base', 'http://localhost:4521');
const name = arg('name', 'check');
const query = arg('query', 'quality=high');
const channel = arg('channel', 'chrome');
const seconds = Number(arg('seconds', '10'));
const out = arg('out', 'docs/screenshots');
const width = Number(arg('width', '1600'));
const height = Number(arg('height', '800'));
const dpr = Number(arg('dpr', '1.25'));
const walk = arg('walk', '0') === '1';

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel,
  headless: false,
  args: [
    '--use-angle=d3d11',
    '--mute-audio',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    ...(arg('uncapped', '0') === '1' ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
  ],
});
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
const page = await context.newPage();
await page.bringToFront();
const log = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning' || /THREE|WebGL|context|GPU/i.test(m.text()))
    log.push(`${m.type()}: ${m.text().slice(0, 600)}`);
});
page.on('pageerror', (e) => log.push(`pageerror: ${e.message.slice(0, 600)}`));
await page.addInitScript(() => {
  window.__ctxEvents = [];
  const rec = (type) => (e) =>
    window.__ctxEvents.push({ type, t: Math.round(performance.now()), cancelable: e.cancelable });
  document.addEventListener('webglcontextlost', rec('lost'), true);
  document.addEventListener('webglcontextrestored', rec('restored'), true);
  // Count expensive GL calls so a multi-second stall can be tied to what the app was doing (shader links,
  // render-target / texture / buffer creation).
  window.__gl = { link: 0, tex: 0, rb: 0, fb: 0, buf: 0, shader: 0 };
  for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
    const wrap = (name, key) => {
      const orig = C.prototype[name];
      if (!orig) return;
      C.prototype[name] = function (...a) {
        window.__gl[key]++;
        return orig.apply(this, a);
      };
    };
    wrap('linkProgram', 'link');
    wrap('texImage2D', 'tex');
    wrap('texStorage2D', 'tex');
    wrap('renderbufferStorageMultisample', 'rb');
    wrap('createFramebuffer', 'fb');
    wrap('bufferData', 'buf');
    wrap('compileShader', 'shader');
  }
  window.__stalls = [];
  // Frame pacing independent of the app's own loop.
  window.__frames = [];
  let last = performance.now();
  const tick = (t) => {
    if (t - last > 300)
      window.__stalls.push({ at: Math.round(t), ms: Math.round(t - last), gl: { ...window.__gl } });
    window.__frames.push(t - last);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

/** Mean brightness / lit fraction of the central 3D area of a screenshot, decoded in-page. */
async function measure(buf) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(
      Math.floor(img.width * 0.25),
      Math.floor(img.height * 0.3),
      Math.floor(img.width * 0.5),
      Math.floor(img.height * 0.4),
    ).data;
    let sum = 0;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
      sum += l;
      if (l > 12) lit++;
    }
    return {
      mean: +(sum / (d.length / 4)).toFixed(1),
      litFraction: +(lit / (d.length / 4)).toFixed(3),
    };
  }, buf.toString('base64'));
}

// Never make noise on the dev machine: the game's synthesized audio is off for every check.
const url = `${base}/?${query}${/(^|&)sound=/.test(query) ? '' : '&sound=0'}`;
const t0 = Date.now();
await page.goto(url, { timeout: 120_000 });
let loaded = true;
try {
  await page.locator('.loading.done').waitFor({ state: 'attached', timeout: 120_000 });
} catch {
  loaded = false;
}
const loadMs = Date.now() - t0;
// --keys=o,v: keys pressed once after load (e.g. `o` = overview, `v` = fly), 400 ms apart.
for (const k of arg('keys', '').split(',').filter(Boolean)) {
  await page.waitForTimeout(400);
  await page.keyboard.press(k);
}
if (walk) await page.keyboard.down('w');
await page.evaluate(() => (window.__frames.length = 0));
// --losectx=1: force a WebGL context loss (WEBGL_lose_context) and then a restore, to see whether the app recovers.
let ctxTest = null;
if (arg('losectx', '0') === '1') {
  await page.waitForTimeout(4000);
  const before = await measure(await page.screenshot());
  await page.evaluate(() => {
    const c = [...document.querySelectorAll('canvas')].find((x) => x.width > 500);
    window.__lose = c.getContext('webgl2').getExtension('WEBGL_lose_context');
    window.__lose.loseContext();
  });
  await page.waitForTimeout(1500);
  const lostShot = await measure(await page.screenshot({ path: `${out}/${name}-ctx-lost.png` }));
  await page.evaluate(() => window.__lose.restoreContext());
  await page.waitForTimeout(6000);
  const restoredShot = await measure(
    await page.screenshot({ path: `${out}/${name}-ctx-restored.png` }),
  );
  const ov = await page.evaluate(
    () => document.querySelector('.debug-overlay')?.textContent?.replace(/\n/g, ' | ') ?? null,
  );
  ctxTest = { before, lostShot, restoredShot, overlayAfter: ov };
}
// --toggle=1: switch graphics quality at runtime through the settings panel (High -> Low -> High), which
// unmounts / remounts the post-fx composer, and check the scene keeps rendering after each switch.
let toggleTest = null;
if (arg('toggle', '0') === '1') {
  const step = async (label) => {
    await page.waitForTimeout(3000);
    const m = await measure(await page.screenshot({ path: `${out}/${name}-${label}.png` }));
    const o = await page.evaluate(
      () => document.querySelector('.debug-overlay')?.textContent?.replace(/\n/g, ' | ') ?? null,
    );
    return { label, ...m, overlay: o };
  };
  const pick = async (choice) => {
    await page.keyboard.press(',');
    await page.getByRole('radio', { name: choice }).first().check({ force: true });
    await page.getByRole('button', { name: 'Close settings' }).click();
  };
  toggleTest = [await step('start')];
  await pick('Low');
  toggleTest.push(await step('after-low'));
  await pick('High');
  toggleTest.push(await step('after-high'));
}
const timelineStep = Number(arg('timeline', '0'));
const timeline = [];
if (timelineStep > 0) {
  for (let t = timelineStep; t <= seconds; t += timelineStep) {
    await page.waitForTimeout(timelineStep * 1000);
    const b = await measure(await page.screenshot());
    const o = await page.evaluate(
      () => document.querySelector('.debug-overlay')?.textContent?.replace(/\n/g, ' | ') ?? null,
    );
    timeline.push({ t, ...b, overlay: o });
  }
} else {
  await page.waitForTimeout(seconds * 1000);
}
if (walk) await page.keyboard.up('w');

const stats = await page.evaluate(() => {
  const f = window.__frames.slice().sort((a, b) => a - b);
  const pick = (p) => f[Math.min(f.length - 1, Math.floor(f.length * p))] ?? 0;
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a',
    rafFrames: f.length,
    rafSeq: window.__frames.slice(0, 40).map((x) => Math.round(x)),
    rafP50: +pick(0.5).toFixed(1),
    rafP95: +pick(0.95).toFixed(1),
    rafMax: +(f[f.length - 1] ?? 0).toFixed(1),
    app: window.__debugStats ? { ...window.__debugStats } : null,
    ctx: window.__ctxEvents,
    stalls: window.__stalls.slice(0, 12),
    glTotals: window.__gl,
    overlay: document.querySelector('.debug-overlay')?.textContent ?? null,
    visibility: `${document.visibilityState}/${document.hasFocus() ? 'focus' : 'nofocus'}`,
    canvases: [...document.querySelectorAll('canvas')].map((x) => `${x.width}x${x.height}`),
  };
});

const shotPath = `${out}/${name}.png`;
const png = await page.screenshot({ path: shotPath });
const brightness = await measure(png);
await browser.close();

const lost = stats.ctx.some((e) => e.type === 'lost') && !ctxTest;
const black = brightness.litFraction < 0.05 || timeline.some((x) => x.litFraction < 0.05);
const result = {
  name,
  url,
  channel,
  loaded,
  loadMs,
  ...stats,
  brightness,
  timeline,
  ctxTest,
  toggleTest,
  black,
  lost,
  log: log.slice(0, 12),
};
console.log(JSON.stringify(result, null, 1));
process.exit(
  !loaded || black || lost || log.some((l) => l.startsWith('error') || l.startsWith('pageerror'))
    ? 1
    : 0,
);
