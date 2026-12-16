#!/usr/bin/env node
// One-off converter: public/data/terrain.bin float32 / int16 -> delta-coded int16 centimetres (+ terrain.json format/scale).
// For machines without the pipeline's raw downloads. Idempotent (does nothing if already int16-le).
// Usage: node scripts/terrain-to-int16.mjs [dataDir]
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? 'public/data');
const metaPath = path.join(dir, 'terrain.json');
const binPath = path.join(dir, 'terrain.bin');
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
if (meta.format === 'int16-le-delta') {
  console.log('terrain already int16-le-delta; nothing to do');
  process.exit(0);
}
const buf = fs.readFileSync(binPath);
const f =
  meta.format === 'int16-le'
    ? Float32Array.from(
        new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2),
        (v) => v / 100,
      )
    : new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const width = meta.width;
const cm = new Int16Array(f.length);
const units = new Int32Array(f.length);
let maxErr = 0;
for (let i = 0; i < f.length; i++) {
  const v = Math.round(f[i] * 100);
  if (v < -32768 || v > 32767) throw new Error(`height ${f[i]} out of int16 cm range`);
  units[i] = v;
  const prev = i % width === 0 ? (i >= width ? units[i - width] : 0) : units[i - 1];
  cm[i] = v - prev;
  maxErr = Math.max(maxErr, Math.abs(v / 100 - f[i]));
}
fs.writeFileSync(binPath, Buffer.from(cm.buffer));
fs.writeFileSync(
  metaPath,
  JSON.stringify({ ...meta, format: 'int16-le-delta', scale: 0.01 }, null, 1),
);
console.log(
  `terrain.bin: ${buf.length} -> ${cm.byteLength} bytes (max error ${maxErr.toFixed(4)} m)`,
);
