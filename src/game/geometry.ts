import type { GameBuilding, XZ } from './types';

export function pointInRing(x: number, z: number, ring: readonly XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Inside the outline and not inside one of its courtyard holes. */
export function pointInBuilding(x: number, z: number, b: GameBuilding): boolean {
  if (!pointInRing(x, z, b.outline)) return false;
  return !b.holes.some((h) => pointInRing(x, z, h));
}

/** Inside a courtyard hole of the building. */
export function pointInCourtyard(x: number, z: number, b: GameBuilding): boolean {
  return b.holes.some((h) => pointInRing(x, z, h));
}

/** Distance from a point to the nearest edge of a ring. */
export function distToRing(x: number, z: number, ring: readonly XZ[]): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz)));
  }
  return best;
}
