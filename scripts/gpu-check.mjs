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
  if (m.type() === 'error' || m.type() === 'warning') log.push(`${m.type()}: ${m.text().slice(0, 600)}`);
});
page.on('pageerror', (e) => log.push(`pageerror: ${e.message.slice(0, 600)}`));
await page.addInitScript(() => {
  window.__ctxEvents = [];
  const rec = (type) => (e) =>
    window.__ctxEvents.push({ type, t: Math.round(performance.now()), cancelable: e.cancelable });
  document.addEventListener('webglcontextlost', rec('lost'), true);
  document.addEventListener('webglcontextrestored', rec('restored'), true);
  // Frame pacing independent of the app's own loop.
  window.__frames = [];
  let last = performance.now();
  const tick = (t) => {
    window.__frames.push(t - last);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const url = `${base}/?${query}`;
const t0 = Date.now();
await page.goto(url);
let loaded = true;
try {
  await page.locator('.loading.done').waitFor({ state: 'attached', timeout: 120_000 });
} catch {
  loaded = false;
}
const loadMs = Date.now() - t0;
if (walk) await page.keyboard.down('w');
await page.evaluate(() => (window.__frames.length = 0));
await page.waitForTimeout(seconds * 1000);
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
    overlay: document.querySelector('.debug-overlay')?.textContent ?? null,
    visibility: `${document.visibilityState}/${document.hasFocus() ? 'focus' : 'nofocus'}`,
    canvases: [...document.querySelectorAll('canvas')].map((x) => `${x.width}x${x.height}`),
  };
});

const shotPath = `${out}/${name}.png`;
const png = await page.screenshot({ path: shotPath });
// Mean brightness of the central 3D area, decoded in-page (no image libs needed here).
const brightness = await page.evaluate(async (b64) => {
  const img = new Image();
  img.src = `data:image/png;base64,${b64}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const x0 = Math.floor(img.width * 0.25);
  const y0 = Math.floor(img.height * 0.3);
  const w = Math.floor(img.width * 0.5);
  const h = Math.floor(img.height * 0.4);
  const d = g.getImageData(x0, y0, w, h).data;
  let sum = 0;
  let lit = 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
    sum += l;
    if (l > 12) lit++;
  }
  return { mean: +(sum / (d.length / 4)).toFixed(1), litFraction: +(lit / (d.length / 4)).toFixed(3) };
}, png.toString('base64'));
await browser.close();

const lost = stats.ctx.some((e) => e.type === 'lost');
const black = brightness.litFraction < 0.05;
const result = { name, url, channel, loaded, loadMs, ...stats, brightness, black, lost, log: log.slice(0, 12) };
console.log(JSON.stringify(result, null, 1));
process.exit(!loaded || black || lost || log.some((l) => l.startsWith('error') || l.startsWith('pageerror')) ? 1 : 0);
