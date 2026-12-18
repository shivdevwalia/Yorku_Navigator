// Post-processing step: makes public/data/navgraph.json walkable in the 3D world.
//
// The world has no interiors and building walls are solid (src/world/RealWorld.ts), so navgraph
// edges through solid footprints (OSM indoor corridors and passages) lead the player into walls.
// This step removes them, joins cut-off pieces back with clear links, re-snaps doors whose path was
// removed and updates the entrance `node` ids in buildings.json. Logic: src/core/navClean.ts.
//
// Runs on its own over the committed files (no raw/ data needed): `npm run walkable`.
// `npm run build` runs it after the main build. Idempotent: a second run changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { cleanNavGraph } from '../../src/core/navClean.js';
import type { RawBuildingEntrances, RawNavGraph } from '../../src/core/navClean.js';
import { footprintBase, SolidIndex, walkBlockingFootprints } from '../../src/core/walkable.js';
import type { SolidBuildingInput } from '../../src/core/walkable.js';
import { Terrain } from '../../src/world/terrain.js';
import { PUBLIC_DATA_DIR } from './lib/config.js';
import { PASSAGE_CLEAR, passageClear, readPassages } from '../../src/core/passage.js';

const log = (m: string): void => console.log(`[walkable] ${m}`);

type Pt = [number, number];
interface RawBuilding {
  id: string;
  outline: Pt[];
  holes?: Pt[][];
  height: number;
  buildingType?: string;
  parts?: { outline: Pt[]; height: number; minHeight?: number }[];
  passages?: { points: Pt[]; clearance?: number; clear?: number }[];
  entrances?: RawBuildingEntrances['entrances'];
}

/** Same decoding as `parseTerrain` in src/world/worldData.ts (int16-le-delta / int16-le centimetres). */
export function loadTerrain(dir: string): Terrain {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'terrain.json'), 'utf8'));
  const buf = fs.readFileSync(path.join(dir, 'terrain.bin'));
  const n = buf.byteLength / 2;
  const scale = meta.scale ?? 0.01;
  const heights = new Float32Array(n);
  if (meta.format === 'int16-le') {
    for (let i = 0; i < n; i++) heights[i] = buf.readInt16LE(i * 2) * scale;
  } else if (meta.format === 'int16-le-delta') {
    const units = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const d = buf.readInt16LE(i * 2);
      const prev = i % meta.width === 0 ? (i >= meta.width ? units[i - meta.width] : 0) : units[i - 1];
      units[i] = prev + d;
      heights[i] = units[i] * scale;
    }
  } else {
    throw new Error(`terrain.json: unsupported format ${meta.format}`);
  }
  return new Terrain({ x0: meta.x0, z0: meta.z0, spacing: meta.spacing, width: meta.width, height: meta.height }, heights);
}

const xz = (p: Pt) => ({ x: p[0], z: p[1] });

export function solidIndexFor(buildings: RawBuilding[], terrain: Terrain): SolidIndex {
  const input: SolidBuildingInput[] = buildings.map((b) => ({
    id: b.id,
    buildingType: b.buildingType,
    height: b.height,
    outline: b.outline.map(xz),
    holes: (b.holes ?? []).map((h) => h.map(xz)),
    parts: (b.parts ?? []).map((p) => ({ outline: p.outline.map(xz), height: p.height, minHeight: p.minHeight })),
    passages: readPassages(b.passages),
  }));
  return new SolidIndex(walkBlockingFootprints(input, (x, z) => terrain.heightAt(x, z)));
}

function main(): void {
  const dir = PUBLIC_DATA_DIR;
  const navFile = path.join(dir, 'navgraph.json');
  const bFile = path.join(dir, 'buildings.json');
  const nav = JSON.parse(fs.readFileSync(navFile, 'utf8')) as RawNavGraph;
  const bDoc = JSON.parse(fs.readFileSync(bFile, 'utf8')) as { buildings: RawBuilding[] };
  const terrain = loadTerrain(dir);
  const ground = (x: number, z: number) => terrain.heightAt(x, z);
  // Passages: headroom above the building base = rise of the passage floor + its clearance.
  for (const b of bDoc.buildings) {
    if (!b.passages) continue;
    const base = footprintBase(b.outline.map(xz), ground);
    for (const p of b.passages) {
      const c = passageClear(p.points.map(xz), p.clearance ?? PASSAGE_CLEAR, base, ground);
      p.clear = Math.round(c * 100) / 100;
    }
  }
  const solids = solidIndexFor(bDoc.buildings, terrain);
  log(`solid footprints: ${solids.footprints.length}`);

  const entrances: RawBuildingEntrances[] = bDoc.buildings.map((b) => {
    b.entrances ??= [];
    return { id: b.id, entrances: b.entrances, outline: b.outline };
  });
  const { nav: out, report } = cleanNavGraph(nav, entrances, solids, {
    ground: (x, z) => terrain.heightAt(x, z),
  });
  log(JSON.stringify(report));

  fs.writeFileSync(navFile, JSON.stringify(out));
  fs.writeFileSync(bFile, JSON.stringify(bDoc));
  log(`navgraph.json: ${(fs.statSync(navFile).size / 1024).toFixed(0)} KB, buildings.json: ${(fs.statSync(bFile).size / 1024).toFixed(0)} KB`);
}

main();
