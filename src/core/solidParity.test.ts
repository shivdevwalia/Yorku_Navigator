/**
 * Routing and the game must agree on what is solid. On the REAL campus data, the solid test the
 * navgraph clean-up and the router use (`SolidIndex.at`, built from the raw buildings.json like
 * `data-pipeline/src/walkable.ts`) must give the same answer as the 3D world's collision
 * (`RealWorld.buildingAt`, built like `worldStore.ts`) at ~50k points: half spread over the whole
 * campus, half within 2 m of a wall, where a drift in the rules would show first.
 */
import buildingsRaw from '../../public/data/buildings.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { isShelterBox } from '../world/props/shelterBoxes';
import { RealWorld } from '../world/RealWorld';
import type { Terrain } from '../world/terrain';
import { parseWorldBuildings } from '../world/worldData';
import type { WorldBuilding } from '../world/worldData';
import { passageStrips } from './passage';
import { loadRealTerrain, realSolids } from './realCampus.testutil';
import { buildingSolids, SolidIndex, walkBlockingFootprints } from './walkable';

let terrain: Terrain;
let buildings: WorldBuilding[];
let routing: SolidIndex;
let world: RealWorld;

beforeAll(async () => {
  terrain = await loadRealTerrain();
  routing = await realSolids();
  buildings = parseWorldBuildings(JSON.parse(buildingsRaw) as unknown, terrain).buildings;
  // As worldStore.ts with props on (the default): shelter boxes are replaced by props.
  world = new RealWorld(
    terrain,
    buildings.flatMap((b) => (isShelterBox(b) ? [] : buildingSolids(b, b.base))),
  );
});

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 25k points over the campus box plus 25k within 2 m of a building wall. */
function samples(): { x: number; z: number }[] {
  const r = rng(20261217);
  const pts: { x: number; z: number }[] = [];
  // Campus data box (CLAUDE.md) in local metres, roughly.
  for (let i = 0; i < 25_000; i++) pts.push({ x: -1050 + r() * 2070, z: -910 + r() * 1750 });
  const rings = buildings.flatMap((b) => [b.outline, ...b.holes, ...b.parts.map((p) => p.outline)]);
  for (let i = 0; i < 25_000; i++) {
    const ring = rings[Math.floor(r() * rings.length)]!;
    const k = Math.floor(r() * ring.length);
    const a = ring[k]!;
    const b = ring[(k + 1) % ring.length]!;
    const t = r();
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const off = (r() * 2 - 1) * 2; // across the wall, ±2 m
    pts.push({
      x: a.x + (b.x - a.x) * t - ((b.z - a.z) / len) * off,
      z: a.z + (b.z - a.z) * t + ((b.x - a.x) / len) * off,
    });
  }
  // Open passages (archways): 400 points round each strip, where the cut walls are.
  for (const b of buildings) {
    for (const p of b.passages ?? []) {
      for (const strip of passageStrips(p, b.outline, b.passages)) {
        const xs = strip.map((q) => q.x);
        const zs = strip.map((q) => q.z);
        const x0 = Math.min(...xs) - 2;
        const z0 = Math.min(...zs) - 2;
        const w = Math.max(...xs) + 2 - x0;
        const h = Math.max(...zs) + 2 - z0;
        for (let i = 0; i < 400; i++) pts.push({ x: x0 + r() * w, z: z0 + r() * h });
      }
    }
  }
  return pts;
}

describe('routing solids == game collision (real data)', () => {
  it('agrees at 50k points', () => {
    const pts = samples();
    const mismatches: string[] = [];
    let solid = 0;
    for (const p of pts) {
      const r = routing.at(p.x, p.z)?.id ?? null;
      const w = world.buildingAt(p.x, p.z);
      if (w) solid++;
      if ((r === null) !== (w === null))
        mismatches.push(`(${p.x.toFixed(2)}, ${p.z.toFixed(2)}) routing=${r} world=${w}`);
    }
    console.log(
      `solid parity: ${pts.length} points, ${solid} solid, ${mismatches.length} mismatches`,
    );
    expect(mismatches.slice(0, 20)).toEqual([]);
    // The sample really exercises both sides of the walls.
    expect(solid).toBeGreaterThan(10_000);
    expect(pts.length - solid).toBeGreaterThan(10_000);
  });

  it('the app-side SolidIndex (navContext, from parsed buildings) matches the pipeline one', () => {
    const app = new SolidIndex(walkBlockingFootprints(buildings, (x, z) => terrain.heightAt(x, z)));
    expect(app.footprints.map((f) => f.id)).toEqual(routing.footprints.map((f) => f.id));
    expect(app.footprints.length).toBeGreaterThan(500);
  });
});
