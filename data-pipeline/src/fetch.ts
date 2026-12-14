// Downloads raw source data into data-pipeline/raw/ (gitignored). Re-runnable and cache-aware:
// anything already on disk is skipped. Delete a file/folder in raw/ to force a re-download.
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import * as shapefile from 'shapefile';
import { BBOX, RAW_DIR } from './lib/config.js';
import { downloadToFile, httpGet, sleep } from './lib/http.js';

const report: Record<string, unknown> = {};
const log = (m: string): void => console.log(`[fetch] ${m}`);

// ---------------------------------------------------------------------------------------------
// 1. OpenStreetMap via the official API (small tiles, rate limited, deduped later in build)
// ---------------------------------------------------------------------------------------------
const OSM_DIR = path.join(RAW_DIR, 'osm');
const OSM_API = 'https://api.openstreetmap.org/api/0.6';

interface Box {
  s: number;
  w: number;
  n: number;
  e: number;
}

async function fetchOsmTile(box: Box, name: string, stats: { tiles: number; split: number }): Promise<void> {
  const file = path.join(OSM_DIR, 'tiles', `${name}.json`);
  if (fs.existsSync(file) || fs.existsSync(file + '.split')) {
    stats.tiles++;
    if (fs.existsSync(file + '.split')) {
      for (const [i, sub] of splitBox(box).entries()) await fetchOsmTile(sub, `${name}_${i}`, stats);
    }
    return;
  }
  const url = `${OSM_API}/map.json?bbox=${box.w.toFixed(5)},${box.s.toFixed(5)},${box.e.toFixed(5)},${box.n.toFixed(5)}`;
  const res = await httpGet(url, { timeoutMs: 180_000 });
  await sleep(1200); // be polite
  if (res.status === 400 || res.status === 509) {
    // "Too many nodes" -> quarter the tile
    log(`tile ${name} too dense (HTTP ${res.status}); splitting`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.split', '');
    stats.split++;
    for (const [i, sub] of splitBox(box).entries()) await fetchOsmTile(sub, `${name}_${i}`, stats);
    return;
  }
  if (!res.ok) throw new Error(`OSM tile ${name}: HTTP ${res.status}`);
  const text = await res.text();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  stats.tiles++;
  log(`tile ${name}: ${(text.length / 1024).toFixed(0)} KB`);
}

function splitBox(b: Box): Box[] {
  const mz = (b.s + b.n) / 2,
    mx = (b.w + b.e) / 2;
  return [
    { s: b.s, w: b.w, n: mz, e: mx },
    { s: b.s, w: mx, n: mz, e: b.e },
    { s: mz, w: b.w, n: b.n, e: mx },
    { s: mz, w: mx, n: b.n, e: b.e },
  ];
}

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string }[];
  nodes?: number[];
}

async function fetchOsm(): Promise<void> {
  const stats = { tiles: 0, split: 0 };
  const dLat = 0.004,
    dLon = 0.005;
  const rows = Math.ceil((BBOX.north - BBOX.south) / dLat);
  const cols = Math.ceil((BBOX.east - BBOX.west) / dLon);
  const wh = (BBOX.north - BBOX.south) / rows;
  const ww = (BBOX.east - BBOX.west) / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const box = { s: BBOX.south + r * wh, n: BBOX.south + (r + 1) * wh, w: BBOX.west + c * ww, e: BBOX.west + (c + 1) * ww };
      await fetchOsmTile(box, `t${r}_${c}`, stats);
    }
  }
  log(`OSM tiles ready: ${stats.tiles} (${stats.split} split)`);
  report.osmTiles = stats;

  // Multipolygon relations whose member ways fall outside a tile are incomplete: fetch them in full.
  const ways = new Set<number>();
  const rels = new Map<number, OsmElement>();
  const walk = (dir: string): string[] =>
    fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f)) : [];
  for (const f of walk(path.join(OSM_DIR, 'tiles'))) {
    const j = JSON.parse(fs.readFileSync(f, 'utf8')) as { elements: OsmElement[] };
    for (const el of j.elements) {
      if (el.type === 'way') ways.add(el.id);
      else if (el.type === 'relation' && el.tags?.type === 'multipolygon') rels.set(el.id, el);
    }
  }
  let fetched = 0;
  for (const [id, rel] of rels) {
    const missing = (rel.members ?? []).some((m) => m.type === 'way' && !ways.has(m.ref));
    if (!missing) continue;
    const file = path.join(OSM_DIR, 'relations', `${id}.json`);
    if (fs.existsSync(file)) continue;
    const res = await httpGet(`${OSM_API}/relation/${id}/full.json`);
    await sleep(1200);
    if (!res.ok) {
      log(`relation ${id} full: HTTP ${res.status} (skipped)`);
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, await res.text());
    fetched++;
  }
  log(`completed ${fetched} multipolygon relations with missing members`);
  report.osmRelationsCompleted = fetched;
}

// ---------------------------------------------------------------------------------------------
// 2. Overpass reachability probe (informational: known to be blocked on the dev machine)
// ---------------------------------------------------------------------------------------------
async function probeOverpass(): Promise<void> {
  const out: Record<string, string> = {};
  for (const base of [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ]) {
    try {
      const res = await fetch(base + '?data=' + encodeURIComponent('[out:json][timeout:5];node(43.7735,-79.5019,43.7736,-79.5018);out count;'), {
        headers: { 'User-Agent': 'yorku-navigator-pipeline/0.1' },
        signal: AbortSignal.timeout(10_000),
      });
      out[base] = `HTTP ${res.status}`;
    } catch (e) {
      out[base] = `failed: ${(e as Error).message}${(e as { cause?: Error }).cause ? ' / ' + (e as { cause?: Error }).cause?.message : ''}`;
    }
  }
  log('overpass probe: ' + JSON.stringify(out));
  report.overpassProbe = out;
}

// ---------------------------------------------------------------------------------------------
// 3. City of Toronto 3D Massing (city-wide shapefile -> keep only the Keele bbox)
// ---------------------------------------------------------------------------------------------
const MASSING_DIR = path.join(RAW_DIR, 'massing');
const MASSING_URL =
  'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/387b2e3b-2a76-4199-8b3b-0b7d22e2ec10/resource/41b2075d-1aad-4b17-9f61-7bf2de404cd8/download/3dmassingshapefile_2026_wgs84.zip';

async function fetchMassing(): Promise<void> {
  const subset = path.join(MASSING_DIR, 'keele.geojson');
  if (fs.existsSync(subset)) {
    log('massing subset cached');
    return;
  }
  const zipFile = path.join(MASSING_DIR, '3dmassing_2026_shp.zip');
  if (!fs.existsSync(zipFile)) {
    log('downloading Toronto 3D Massing (~166 MB)...');
    await downloadToFile(MASSING_URL, zipFile);
  }
  const extracted = path.join(MASSING_DIR, 'extracted');
  fs.mkdirSync(extracted, { recursive: true });
  const zip = new AdmZip(zipFile);
  for (const e of zip.getEntries()) {
    if (/\.(shp|dbf|prj|cpg)$/i.test(e.entryName) && !fs.existsSync(path.join(extracted, e.entryName))) {
      log(`extracting ${e.entryName} (${(e.header.size / 1e6).toFixed(0)} MB)`);
      zip.extractEntryTo(e, extracted, false, true);
    }
  }
  const shp = fs.readdirSync(extracted).find((f) => f.toLowerCase().endsWith('.shp'));
  if (!shp) throw new Error('no .shp in massing zip');
  log('filtering massing records to campus bbox (streams ~3M records)...');
  const src = await shapefile.open(path.join(extracted, shp), path.join(extracted, shp.replace(/\.shp$/i, '.dbf')));
  // NOTE: despite the "WGS84" name, the shapefile is in Web Mercator (EPSG:3857) metres (see .prj).
  const R = 6378137;
  const mercToLon = (x: number): number => ((x / R) * 180) / Math.PI;
  const mercToLat = (y: number): number => ((2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180) / Math.PI;
  const m = 0.002; // small margin (degrees)
  const features: unknown[] = [];
  let n = 0;
  type Geom = { type: string; coordinates: number[][][] | number[][][][] };
  for (;;) {
    const r = await src.read();
    if (r.done) break;
    n++;
    const f = r.value as { geometry: Geom | null; properties: unknown };
    const g = f.geometry;
    if (!g) continue;
    const first = g.type === 'Polygon' ? (g.coordinates as number[][][])[0][0] : (g.coordinates as number[][][][])[0][0][0];
    const lon = mercToLon(first[0]),
      lat = mercToLat(first[1]);
    if (lon < BBOX.west - m || lon > BBOX.east + m || lat < BBOX.south - m || lat > BBOX.north + m) {
      if (n % 500_000 === 0) log(`  ...${n} records scanned, ${features.length} kept`);
      continue;
    }
    const conv = (ring: number[][]): number[][] => ring.map((p) => [mercToLon(p[0]), mercToLat(p[1])]);
    const coords =
      g.type === 'Polygon'
        ? (g.coordinates as number[][][]).map(conv)
        : (g.coordinates as number[][][][]).map((poly) => poly.map(conv));
    features.push({ type: 'Feature', properties: f.properties, geometry: { type: g.type, coordinates: coords } });
    if (n % 500_000 === 0) log(`  ...${n} records scanned, ${features.length} kept`);
  }
  fs.writeFileSync(subset, JSON.stringify({ type: 'FeatureCollection', features }));
  log(`massing: ${n} records scanned, ${features.length} kept`);
  report.massing = { scanned: n, kept: features.length };
  fs.rmSync(extracted, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------------------------
// 4. AWS Terrain Tiles (Terrarium PNG, z15)
// ---------------------------------------------------------------------------------------------
export const TERRAIN_Z = 15;
export function lonToTileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * 2 ** z;
}
export function latToTileY(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}

async function fetchTerrain(): Promise<void> {
  const x0 = Math.floor(lonToTileX(BBOX.west, TERRAIN_Z) - 0.05),
    x1 = Math.floor(lonToTileX(BBOX.east, TERRAIN_Z) + 0.05);
  const y0 = Math.floor(latToTileY(BBOX.north, TERRAIN_Z) - 0.05),
    y1 = Math.floor(latToTileY(BBOX.south, TERRAIN_Z) + 0.05);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const file = path.join(RAW_DIR, 'terrain', `${TERRAIN_Z}_${x}_${y}.png`);
      if (fs.existsSync(file)) continue;
      await downloadToFile(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TERRAIN_Z}/${x}/${y}.png`, file);
      log(`terrain tile ${TERRAIN_Z}/${x}/${y}`);
    }
  }
  log('terrain tiles ready');
}

async function main(): Promise<void> {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  await probeOverpass();
  await fetchOsm();
  await fetchTerrain();
  await fetchMassing();
  fs.writeFileSync(path.join(RAW_DIR, 'fetch-report.json'), JSON.stringify({ at: new Date().toISOString(), ...report }, null, 2));
  log('done');
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('fetch.ts')) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
