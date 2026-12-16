// Decodes AWS Terrarium tiles into a regular heightmap in the local metre frame.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { BBOX, LAT0, LON0, PUBLIC_DATA_DIR, RAW_DIR } from './lib/config.js';
import { project, unproject } from './lib/geo.js';

const Z = 15;
const TILE = 256;
export const TERRAIN_SPACING = 4; // metres

const lonToTileX = (lon: number): number => ((lon + 180) / 360) * 2 ** Z;
const latToTileY = (lat: number): number => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z;
};

export interface Terrain {
  x0: number;
  z0: number;
  spacing: number;
  width: number;
  height: number;
  /** metres relative to the ground at the origin, row-major (row = z, column = x) */
  data: Float32Array;
  min: number;
  max: number;
  originElevationAsl: number;
  /** bilinear sample; clamps outside the grid */
  heightAt(x: number, z: number): number;
}

export function buildTerrain(): Terrain {
  // Mosaic of all downloaded tiles
  const files = fs.readdirSync(path.join(RAW_DIR, 'terrain')).filter((f) => f.endsWith('.png'));
  if (!files.length) throw new Error('No terrain tiles in raw/terrain — run `npm run fetch` first.');
  const tiles = files.map((f) => {
    const [, x, y] = f.replace('.png', '').split('_').map(Number);
    return { x, y, png: PNG.sync.read(fs.readFileSync(path.join(RAW_DIR, 'terrain', f))) };
  });
  const tx0 = Math.min(...tiles.map((t) => t.x)),
    ty0 = Math.min(...tiles.map((t) => t.y));
  const tx1 = Math.max(...tiles.map((t) => t.x)),
    ty1 = Math.max(...tiles.map((t) => t.y));
  const mw = (tx1 - tx0 + 1) * TILE,
    mh = (ty1 - ty0 + 1) * TILE;
  const elev = new Float32Array(mw * mh).fill(NaN);
  for (const t of tiles) {
    for (let py = 0; py < TILE; py++)
      for (let px = 0; px < TILE; px++) {
        const i = (py * TILE + px) * 4;
        const e = t.png.data[i] * 256 + t.png.data[i + 1] + t.png.data[i + 2] / 256 - 32768;
        elev[((t.y - ty0) * TILE + py) * mw + (t.x - tx0) * TILE + px] = e;
      }
  }
  // elevation (ASL metres) at a lat/lon, bilinear on pixel centres
  const aslAt = (lat: number, lon: number): number => {
    const fx = (lonToTileX(lon) - tx0) * TILE - 0.5;
    const fy = (latToTileY(lat) - ty0) * TILE - 0.5;
    const ix = Math.max(0, Math.min(mw - 2, Math.floor(fx))),
      iy = Math.max(0, Math.min(mh - 2, Math.floor(fy)));
    const ax = Math.max(0, Math.min(1, fx - ix)),
      ay = Math.max(0, Math.min(1, fy - iy));
    const v00 = elev[iy * mw + ix],
      v10 = elev[iy * mw + ix + 1],
      v01 = elev[(iy + 1) * mw + ix],
      v11 = elev[(iy + 1) * mw + ix + 1];
    return v00 * (1 - ax) * (1 - ay) + v10 * ax * (1 - ay) + v01 * (1 - ax) * ay + v11 * ax * ay;
  };

  const originAsl = aslAt(LAT0, LON0);
  const sw = project(BBOX.south, BBOX.west),
    ne = project(BBOX.north, BBOX.east);
  const s = TERRAIN_SPACING;
  const x0 = Math.floor(Math.min(sw.x, ne.x) / s) * s,
    z0 = Math.floor(Math.min(sw.z, ne.z) / s) * s;
  const xMax = Math.ceil(Math.max(sw.x, ne.x) / s) * s,
    zMax = Math.ceil(Math.max(sw.z, ne.z) / s) * s;
  const width = Math.round((xMax - x0) / s) + 1,
    height = Math.round((zMax - z0) / s) + 1;
  const data = new Float32Array(width * height);
  let min = Infinity,
    max = -Infinity;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const { lat, lon } = unproject(x0 + i * s, z0 + j * s);
      const h = Math.round((aslAt(lat, lon) - originAsl) * 100) / 100;
      data[j * width + i] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  const heightAt = (x: number, z: number): number => {
    const fx = Math.max(0, Math.min(width - 1.0001, (x - x0) / s)),
      fz = Math.max(0, Math.min(height - 1.0001, (z - z0) / s));
    const i = Math.floor(fx),
      j = Math.floor(fz);
    const ax = fx - i,
      az = fz - j;
    const a = data[j * width + i],
      b = data[j * width + i + 1],
      c = data[(j + 1) * width + i],
      d = data[(j + 1) * width + i + 1];
    return a * (1 - ax) * (1 - az) + b * ax * (1 - az) + c * (1 - ax) * az + d * ax * az;
  };
  return { x0, z0, spacing: s, width, height, data, min, max, originElevationAsl: originAsl, heightAt };
}

export function writeTerrain(t: Terrain): void {
  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
  // Heights are already rounded to centimetres, so int16 centimetres loses nothing and halves the file.
  const cm = new Int16Array(t.data.length);
  for (let i = 0; i < cm.length; i++) cm[i] = Math.round(t.data[i] * 100);
  fs.writeFileSync(path.join(PUBLIC_DATA_DIR, 'terrain.bin'), Buffer.from(cm.buffer, cm.byteOffset, cm.byteLength));
  const meta = {
    format: 'int16-le-delta',
    scale: 0.01,
    layout: 'row-major; index = row * width + col; row 0 is the northernmost (min z)',
    origin: { lat: LAT0, lon: LON0 },
    x0: t.x0,
    z0: t.z0,
    spacing: t.spacing,
    width: t.width,
    height: t.height,
    min: Math.round(t.min * 100) / 100,
    max: Math.round(t.max * 100) / 100,
    originElevationAsl: Math.round(t.originElevationAsl * 100) / 100,
    source: 'AWS Terrain Tiles (Terrarium) zoom 15',
  };
  fs.writeFileSync(path.join(PUBLIC_DATA_DIR, 'terrain.json'), JSON.stringify(meta, null, 1));
}
