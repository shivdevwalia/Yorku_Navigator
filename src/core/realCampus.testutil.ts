/**
 * Test helpers for checks on the REAL campus data (public/data): the solid footprints the 3D world
 * collides with, built with the real terrain. Only imported by tests (it reads files with node:fs).
 */
import buildingsRaw from '../../public/data/buildings.json?raw';
import { Terrain } from '../world/terrain';
import type { RoutePlan } from './route';
import { SolidIndex, walkBlockingFootprints } from './walkable';
import type { SolidBuildingInput } from './walkable';
import { readPassages } from './passage';

type Pt = [number, number];
interface RawBuilding {
  id: string;
  outline: Pt[];
  holes?: Pt[][];
  height: number;
  buildingType?: string;
  parts?: { outline: Pt[]; height: number; minHeight?: number }[];
  passages?: unknown;
}

/** Terrain from public/data (int16-le-delta), as the app decodes it. */
export async function loadRealTerrain(): Promise<Terrain> {
  // node:fs through a computed specifier: the app's tsconfig has no Node types (tests run in Node).
  const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as {
    readFileSync(
      p: URL,
      enc?: string,
    ): { byteLength: number; readInt16LE(o: number): number } & string;
  };
  const dir = new URL('../../public/data/', import.meta.url);
  const meta = JSON.parse(fs.readFileSync(new URL('terrain.json', dir), 'utf8')) as {
    x0: number;
    z0: number;
    spacing: number;
    width: number;
    height: number;
    scale: number;
  };
  const buf = fs.readFileSync(new URL('terrain.bin', dir));
  const n = buf.byteLength / 2;
  const heights = new Float32Array(n);
  const units = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const d = buf.readInt16LE(i * 2);
    const prev =
      i % meta.width === 0 ? (i >= meta.width ? units[i - meta.width]! : 0) : units[i - 1]!;
    units[i] = prev + d;
    heights[i] = units[i]! * meta.scale;
  }
  return new Terrain(meta, heights);
}

/** The solid footprints of the real campus, with the real terrain. */
export async function realSolids(): Promise<SolidIndex> {
  const terrain = await loadRealTerrain();
  const raw = JSON.parse(buildingsRaw) as { buildings: RawBuilding[] };
  const xz = (p: Pt) => ({ x: p[0], z: p[1] });
  const input: SolidBuildingInput[] = raw.buildings.map((b) => ({
    id: b.id,
    buildingType: b.buildingType,
    height: b.height,
    outline: b.outline.map(xz),
    holes: (b.holes ?? []).map((h) => h.map(xz)),
    parts: (b.parts ?? []).map((p) => ({
      outline: p.outline.map(xz),
      height: p.height,
      minHeight: p.minHeight,
    })),
    passages: readPassages(b.passages),
  }));
  return new SolidIndex(walkBlockingFootprints(input, (x, z) => terrain.heightAt(x, z)));
}

/** Metres of the route polyline deeper than 0.5 m inside a solid footprint. */
export function insideLength(plan: RoutePlan, solids: SolidIndex): number {
  let total = 0;
  for (let i = 1; i < plan.polyline.length; i++) {
    const a = plan.polyline[i - 1]!;
    const b = plan.polyline[i]!;
    total += solids.insideLength(a[0], a[1], b[0], b[1], 0.5);
  }
  return total;
}
