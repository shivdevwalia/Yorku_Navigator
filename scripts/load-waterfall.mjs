#!/usr/bin/env node
// Measures the load waterfall of the production build in headless Chrome over the DevTools protocol
// (no dependencies; needs Node 22 for the global WebSocket). Serves dist/ with gzip like a real host would.
// Usage: npm run build && node scripts/load-waterfall.mjs [--profile=fast4g|none] [--runs=1]
// Env: CHROME=path/to/chrome.exe
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const arg = (n, d) =>
  (process.argv.find((a) => a.startsWith(`--${n}=`)) ?? `--${n}=${d}`).split('=')[1];
const profile = arg('profile', 'fast4g');
const PROFILES = {
  none: null,
  // Chrome DevTools "Fast 4G"-like: 9 Mbit/s down, 1.5 Mbit/s up, 170 ms RTT.
  fast4g: {
    latency: 170,
    downloadThroughput: (9 * 1024 * 1024) / 8,
    uploadThroughput: (1.5 * 1024 * 1024) / 8,
  },
};
const dist = path.resolve('dist');
const MIME = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = path.join(dist, decodeURIComponent(url.pathname));
  if (!p.startsWith(dist)) return res.writeHead(403).end();
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(dist, 'index.html');
  let body = fs.readFileSync(p);
  const headers = { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' };
  if (/gzip/.test(req.headers['accept-encoding'] ?? '')) {
    body = zlib.gzipSync(body);
    headers['content-encoding'] = 'gzip';
  }
  res.writeHead(200, headers).end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const chromePath = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9300 + Math.floor(Math.random() * 500);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waterfall-'));
const chrome = spawn(
  chromePath,
  [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDir}`,
    '--headless=new',
    '--no-first-run',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1280,800',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const cleanup = () => {
  chrome.kill();
  server.close();
  try {
    fs.rmSync(userDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
};
process.on('exit', cleanup);

let targets;
for (let i = 0; i < 50; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 200));
  }
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) pending.get(d.id)(d.result);
  else if (d.method) events.push({ ...d, at: performance.now() });
};
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pending.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });

await send('Network.enable');
await send('Page.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
if (PROFILES[profile])
  await send('Network.emulateNetworkConditions', { offline: false, ...PROFILES[profile] });
const t0 = performance.now();
await send('Page.navigate', { url: `${origin}/?intro=0&tutorial=0` });

// Wait until the loading screen is dismissed (world rendered) or 60 s.
let doneAt = null,
  loadingVisibleAt = null;
for (let i = 0; i < 600 && doneAt === null; i++) {
  await new Promise((r) => setTimeout(r, 100));
  const r = await send('Runtime.evaluate', {
    expression:
      "JSON.stringify({loading: !!document.querySelector('.loading'), done: !!document.querySelector('.loading.done'), canvas: !!document.querySelector('canvas')})",
    returnByValue: true,
  });
  try {
    const v = JSON.parse(r.result.value);
    if (v.loading && loadingVisibleAt === null) loadingVisibleAt = performance.now() - t0;
    if (v.done) doneAt = performance.now() - t0;
  } catch {
    /* page not ready */
  }
}
const reqs = new Map();
for (const e of events) {
  const p = e.params;
  if (e.method === 'Network.requestWillBeSent')
    reqs.set(p.requestId, { url: p.request.url.replace(origin, ''), start: e.at - t0 });
  if (e.method === 'Network.loadingFinished' && reqs.has(p.requestId))
    Object.assign(reqs.get(p.requestId), { end: e.at - t0, bytes: p.encodedDataLength });
}
const rows = [...reqs.values()].filter((r) => r.end);
console.log(`profile=${profile}`);
console.log(`${'start ms'.padStart(8)} ${'end ms'.padStart(8)} ${'kB (wire)'.padStart(10)}  url`);
let total = 0;
for (const r of rows.sort((a, b) => a.start - b.start)) {
  total += r.bytes;
  console.log(
    `${r.start.toFixed(0).padStart(8)} ${r.end.toFixed(0).padStart(8)} ${(r.bytes / 1024).toFixed(1).padStart(10)}  ${r.url}`,
  );
}
console.log(
  `total wire ${(total / 1024).toFixed(0)} kB; loading screen visible ~${loadingVisibleAt?.toFixed(0)} ms; world rendered (loading screen dismissed) ${doneAt === null ? 'NOT within 60 s (software GL?)' : doneAt.toFixed(0) + ' ms'}`,
);
ws.close();
cleanup();
process.exit(0);
