#!/usr/bin/env node
// Size report for the production build: raw / gzip / brotli per file in dist/, grouped, plus totals.
// Usage: npm run build && npm run size   (optional arg: dist dir; --json writes machine-readable output)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const args = process.argv.slice(2);
const json = args.includes('--json');
const dist = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'dist');
if (!fs.existsSync(dist)) {
  console.error(`No ${dist}: run "npm run build" first.`);
  process.exit(1);
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

const SKIP = /[.](png|jpe?g|webp|woff2?|ogg|mp3)$/;
const rows = [];
for (const file of walk(dist)) {
  if (file.endsWith('.map')) continue;
  const buf = fs.readFileSync(file);
  const text = !SKIP.test(file);
  rows.push({
    file: path.relative(dist, file).split(path.sep).join('/'),
    raw: buf.length,
    gzip: text ? zlib.gzipSync(buf, { level: 9 }).length : buf.length,
    brotli: text
      ? zlib.brotliCompressSync(buf, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
        }).length
      : buf.length,
  });
}

const groupOf = (f) => {
  if (f.startsWith('data/')) return 'data';
  if (f.startsWith('models/')) return 'models';
  if (/^assets\/.*\.js$/.test(f)) return 'js';
  if (f.endsWith('.css')) return 'css';
  return 'other';
};
rows.sort((a, b) => groupOf(a.file).localeCompare(groupOf(b.file)) || b.brotli - a.brotli);
const total = (rs) =>
  rs.reduce(
    (t, r) => ({ raw: t.raw + r.raw, gzip: t.gzip + r.gzip, brotli: t.brotli + r.brotli }),
    { raw: 0, gzip: 0, brotli: 0 },
  );
const groups = {};
for (const r of rows) (groups[groupOf(r.file)] ??= []).push(r);

if (json) {
  console.log(JSON.stringify({ rows, total: total(rows) }, null, 2));
  process.exit(0);
}
const kb = (n) => (n / 1024).toFixed(1).padStart(9);
console.log(
  `${'file'.padEnd(52)}${'raw kB'.padStart(9)}${'gzip kB'.padStart(9)}${'brotli kB'.padStart(10)}`,
);
for (const [g, rs] of Object.entries(groups)) {
  for (const r of rs) console.log(`${r.file.padEnd(52)}${kb(r.raw)}${kb(r.gzip)}${kb(r.brotli)}`);
  const t = total(rs);
  console.log(`${`  [${g}] subtotal`.padEnd(52)}${kb(t.raw)}${kb(t.gzip)}${kb(t.brotli)}\n`);
}
const t = total(rows);
console.log(
  `${'TOTAL (budget: < 15 MB downloaded)'.padEnd(52)}${kb(t.raw)}${kb(t.gzip)}${kb(t.brotli)}`,
);
