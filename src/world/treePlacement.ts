/** Where trees go: OSM tree points plus a deterministic Poisson-ish scatter inside wooded areas. */
import { PLAYER_RADIUS } from '../player/movement';
import { mulberry32 } from './hash';
import { pathHalfWidth } from './groundLayers';
import { closestPointOnSegment, pointInPolygon } from './collision';
import { SpatialGrid } from './spatialGrid';
import type { Terrain } from './terrain';
import type { LandusePolygon, NavPath, TreePoint, WorldBuilding } from './worldData';
import { clearOfLines } from './props/clearOfLines';
import { hexagon, makeLineIndex, TRUNK_RADIUS } from './props/propColliders';
import type { Vec2 } from './WorldQuery';

export const TREE_VARIANTS = 3;

export interface TreeInstance {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
  /** 0 = round deciduous, 1 = conifer, 2 = tall oval. */
  variant: number;
  /** 0..1 random value used for colour variation. */
  tint: number;
}

export interface Obstructions {
  /** True if a tree centred here would stand on a building or a walkway/road (with `margin`). */
  blocked(x: number, z: number, margin: number): boolean;
}

/** Spatial lookup of building footprints and path segments. */
export function makeObstructions(
  buildings: readonly Pick<WorldBuilding, 'outline'>[],
  paths: readonly NavPath[],
): Obstructions {
  const bGrid = new SpatialGrid(buildings.length, 32);
  const bBox = buildings.map((b) => {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const p of b.outline) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    return { minX, minZ, maxX, maxZ };
  });
  bBox.forEach((b, i) => bGrid.insert(i, b.minX, b.minZ, b.maxX, b.maxZ));

  // Path segments: flat arrays ax, az, bx, bz, halfWidth.
  const segs: number[] = [];
  for (const p of paths) {
    if (p.layer !== 0 || p.kind === 'plaza') continue;
    const hw = pathHalfWidth(p.kind);
    for (let i = 0; i + 3 < p.pts.length; i += 2) {
      segs.push(p.pts[i]!, p.pts[i + 1]!, p.pts[i + 2]!, p.pts[i + 3]!, hw);
    }
  }
  const nSegs = segs.length / 5;
  const sGrid = new SpatialGrid(nSegs, 16);
  for (let i = 0; i < nSegs; i++) {
    const [ax, az, bx, bz] = [segs[i * 5]!, segs[i * 5 + 1]!, segs[i * 5 + 2]!, segs[i * 5 + 3]!];
    sGrid.insert(
      i,
      Math.min(ax, bx) - 4,
      Math.min(az, bz) - 4,
      Math.max(ax, bx) + 4,
      Math.max(az, bz) + 4,
    );
  }

  const scratch: number[] = [];
  return {
    blocked(x, z, margin) {
      scratch.length = 0;
      for (const i of sGrid.query(x, z, x, z, scratch)) {
        const a = { x: segs[i * 5]!, z: segs[i * 5 + 1]! };
        const b = { x: segs[i * 5 + 2]!, z: segs[i * 5 + 3]! };
        const c = closestPointOnSegment({ x, z }, a, b);
        if (Math.hypot(x - c.x, z - c.z) < segs[i * 5 + 4]! + margin) return true;
      }
      scratch.length = 0;
      for (const i of bGrid.query(x - margin, z - margin, x + margin, z + margin, scratch)) {
        const bb = bBox[i]!;
        if (
          x < bb.minX - margin ||
          x > bb.maxX + margin ||
          z < bb.minZ - margin ||
          z > bb.maxZ + margin
        )
          continue;
        const ring = buildings[i]!.outline;
        if (pointInPolygon({ x, z }, ring)) return true;
        for (let k = 0; k < ring.length; k++) {
          const c = closestPointOnSegment({ x, z }, ring[k]!, ring[(k + 1) % ring.length]!);
          if (Math.hypot(x - c.x, z - c.z) < margin) return true;
        }
      }
      return false;
    },
  };
}

function inPolygonWithHoles(p: Vec2, poly: LandusePolygon): boolean {
  if (!pointInPolygon(p, poly.outline)) return false;
  for (const h of poly.holes) if (pointInPolygon(p, h)) return false;
  return true;
}

const CONIFER = /pine|spruce|fir|cedar|conifer|larch|picea|pinus|abies|thuja/i;

export interface PlaceTreesInput {
  points: readonly TreePoint[];
  woods: readonly LandusePolygon[];
  /** Entrances (when given) are kept clear of trunks, like every walkway centreline. */
  buildings: readonly (Pick<WorldBuilding, 'outline'> & { entrances?: readonly Vec2[] })[];
  paths: readonly NavPath[];
  terrain: Terrain;
  /** Cap on procedurally scattered trees. */
  maxScattered?: number;
  /** Spacing of the jittered scatter grid (m). */
  spacing?: number;
  /** Move trunks off the walking lines (default true; false is for tests and measurements). */
  clearLines?: boolean;
}

export function placeTrees(input: PlaceTreesInput): TreeInstance[] {
  const { points, woods, terrain } = input;
  const rand = mulberry32(0x7ee5);
  const obstructions = makeObstructions(input.buildings, input.paths);
  const out: TreeInstance[] = [];

  const make = (x: number, z: number, variant: number, scale: number): TreeInstance => ({
    x,
    z,
    y: terrain.heightAt(x, z),
    scale,
    rotation: rand() * Math.PI * 2,
    variant,
    tint: rand(),
  });

  points.forEach((p) => {
    if (obstructions.blocked(p.x, p.z, 0.2)) return;
    const species = p.species;
    let variant = rand() < 0.6 ? 0 : 2;
    if (species && CONIFER.test(species)) variant = 1;
    const scale = p.height ? Math.min(1.7, Math.max(0.7, p.height / 7)) : 0.8 + rand() * 0.5;
    out.push(make(p.x, p.z, variant, scale));
  });

  const spacing = input.spacing ?? 6.5;
  const scattered: TreeInstance[] = [];
  for (const wood of woods) {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const p of wood.outline) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    for (let gx = minX; gx < maxX; gx += spacing) {
      for (let gz = minZ; gz < maxZ; gz += spacing) {
        const x = gx + rand() * spacing;
        const z = gz + rand() * spacing;
        if (rand() < 0.15) continue; // gaps
        if (!inPolygonWithHoles({ x, z }, wood)) continue;
        if (obstructions.blocked(x, z, 1.5)) continue;
        const r = rand();
        scattered.push(make(x, z, r < 0.5 ? 0 : r < 0.75 ? 1 : 2, 0.8 + rand() * 0.7));
      }
    }
  }
  const cap = input.maxScattered ?? 1100;
  if (scattered.length > cap) {
    // Thin evenly rather than truncating, so no wood loses all its trees.
    const keep = cap / scattered.length;
    for (const t of scattered) if (rand() < keep) out.push(t);
  } else {
    out.push(...scattered);
  }
  return input.clearLines === false ? out : keepLinesClear(out, input, obstructions);
}

/**
 * Shift trunks that stand on a walking line (any walkway centreline the router uses, its nodes or an
 * entrance) the smallest distance that clears it, never onto a building, a walkway or another trunk.
 * Trunks with no free spot nearby stay put (their collider is then dropped by `dropBlocking`).
 */
function keepLinesClear(
  trees: TreeInstance[],
  input: PlaceTreesInput,
  obstructions: Obstructions,
): TreeInstance[] {
  const points: Vec2[] = [];
  for (const p of input.paths) {
    for (let i = 0; i + 1 < p.pts.length; i += 2) points.push({ x: p.pts[i]!, z: p.pts[i + 1]! });
  }
  for (const b of input.buildings) if (b.entrances) points.push(...b.entrances);
  const lines = makeLineIndex({ paths: input.paths, points }, PLAYER_RADIUS);
  const trunk = (t: TreeInstance, x: number, z: number) => hexagon(x, z, TRUNK_RADIUS * t.scale);
  const out = trees.slice();
  out.forEach((t, i) => {
    if (!lines.blocks(trunk(t, t.x, t.z))) return;
    const spot = clearOfLines(
      t.x,
      t.z,
      (x, z) => trunk(t, x, z),
      lines,
      (x, z) =>
        !obstructions.blocked(x, z, 0.2) &&
        out.every(
          (o) => o === t || Math.hypot(o.x - x, o.z - z) > TRUNK_RADIUS * (o.scale + t.scale) + 0.3,
        ),
    );
    if (spot) out[i] = { ...t, x: spot.x, z: spot.z, y: input.terrain.heightAt(spot.x, spot.z) };
  });
  return out;
}
