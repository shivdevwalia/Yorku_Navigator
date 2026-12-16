import { countedBuildings } from './catalog';
import { distToRing, pointInBuilding } from './geometry';
import type { GameBuilding, XZ } from './types';

export interface Collectible {
  id: string;
  x: number;
  z: number;
}

export const COLLECT_RADIUS = 1.8;
export const MIN_SPACING = 14;
export const CLEARANCE = 1.5;
const OFFSETS = [5, 6.5, 4, 8];
const ANGLES = [0, 0.45, -0.45, 0.9, -0.9];

/** True when (x, z) is inside a building or hugging its outer wall. */
export function blockedByBuilding(
  x: number,
  z: number,
  buildings: readonly GameBuilding[],
): boolean {
  for (const b of buildings) {
    if (pointInBuilding(x, z, b)) return true;
    if (distToRing(x, z, b.outline) < CLEARANCE) return true;
  }
  return false;
}

/**
 * Places up to `max` tokens on open ground just outside building entrances (coded landmarks first,
 * then the largest named buildings). Deterministic; never inside or against a building.
 */
export function placeCollectibles(buildings: readonly GameBuilding[], max = 36): Collectible[] {
  const candidates = countedBuildings(buildings).sort(
    (a, b) => Number(!!b.code) - Number(!!a.code) || b.area - a.area,
  );
  const out: Collectible[] = [];
  const free = (p: XZ) => out.every((c) => Math.hypot(c.x - p.x, c.z - p.z) >= MIN_SPACING);
  const tryDoor = (b: GameBuilding, idx: number): boolean => {
    const e = b.entrances[idx];
    if (!e) return false;
    let dx = e.x - b.centroid.x;
    let dz = e.z - b.centroid.z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) {
      dx = 0;
      dz = 1;
    } else {
      dx /= l;
      dz /= l;
    }
    for (const off of OFFSETS) {
      for (const a of ANGLES) {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const p = { x: e.x + (dx * c - dz * s) * off, z: e.z + (dx * s + dz * c) * off };
        if (!free(p) || blockedByBuilding(p.x, p.z, buildings)) continue;
        out.push({ id: `c:${b.id}:${idx}`, x: p.x, z: p.z });
        return true;
      }
    }
    return false;
  };
  for (const b of candidates) {
    if (out.length >= max) break;
    tryDoor(b, 0);
  }
  // Second pass: other doors of big buildings, only if the first pass left the map sparse.
  for (const b of candidates) {
    if (out.length >= Math.min(max, 30)) break;
    for (let i = 1; i < b.entrances.length; i++) {
      if (tryDoor(b, i)) break;
    }
  }
  return out;
}

/** Uncollected tokens within pickup range of (x, z). */
export function collectNear(
  tokens: readonly Collectible[],
  collected: ReadonlySet<string>,
  x: number,
  z: number,
  radius = COLLECT_RADIUS,
): Collectible[] {
  return tokens.filter((t) => !collected.has(t.id) && Math.hypot(t.x - x, t.z - z) <= radius);
}
