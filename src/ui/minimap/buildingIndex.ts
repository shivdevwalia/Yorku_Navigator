/**
 * Point-in-polygon lookup over building outlines (for "tap a building on the big map").
 * A uniform grid keeps queries cheap (~1,100 buildings), with an optional tolerance for fat fingers.
 */
import type { Vec2 } from './mapMath';

export interface IndexedBuilding {
  id: string;
  name: string;
  /** True when the data has a real name (not just an id fallback). */
  named: boolean;
  outline: readonly Vec2[];
  holes: readonly (readonly Vec2[])[];
}

export interface BuildingIndex {
  cell: number;
  cells: Map<string, number[]>;
  items: readonly IndexedBuilding[];
  /** Per-item bounding boxes and areas. */
  boxes: Float64Array; // minX, minZ, maxX, maxZ per item
  areas: Float64Array;
}

/** Even-odd ray cast: is (x, z) inside the ring? */
export function pointInPolygon(x: number, z: number, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Distance from a point to the nearest edge of a ring. */
export function distanceToRing(x: number, z: number, ring: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}

/** True when the point is inside the outline and not inside one of its courtyard holes. */
export function pointInBuilding(x: number, z: number, b: IndexedBuilding): boolean {
  if (!pointInPolygon(x, z, b.outline)) return false;
  return !b.holes.some((h) => pointInPolygon(x, z, h));
}

function ringArea(ring: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return Math.abs(a / 2);
}

export function createBuildingIndex(items: readonly IndexedBuilding[], cell = 64): BuildingIndex {
  const cells = new Map<string, number[]>();
  const boxes = new Float64Array(items.length * 4);
  const areas = new Float64Array(items.length);
  items.forEach((b, n) => {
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
    boxes.set([minX, minZ, maxX, maxZ], n * 4);
    areas[n] = ringArea(b.outline);
    if (!Number.isFinite(minX)) return;
    for (let gx = Math.floor(minX / cell); gx <= Math.floor(maxX / cell); gx++) {
      for (let gz = Math.floor(minZ / cell); gz <= Math.floor(maxZ / cell); gz++) {
        const key = `${gx},${gz}`;
        const list = cells.get(key);
        if (list) list.push(n);
        else cells.set(key, [n]);
      }
    }
  });
  return { cell, cells, items, boxes, areas };
}

/**
 * The building under (x, z): the smallest one containing the point (so a tower on a podium wins
 * over the podium's neighbour), else the nearest outline within `tolerance` metres, else null.
 */
export function findBuildingAt(
  index: BuildingIndex,
  x: number,
  z: number,
  tolerance = 0,
): IndexedBuilding | null {
  const { cell, cells, items, boxes, areas } = index;
  const seen = new Set<number>();
  let best = -1;
  let bestArea = Infinity;
  let near = -1;
  let nearDist = tolerance;
  for (
    let gx = Math.floor((x - tolerance) / cell);
    gx <= Math.floor((x + tolerance) / cell);
    gx++
  ) {
    for (
      let gz = Math.floor((z - tolerance) / cell);
      gz <= Math.floor((z + tolerance) / cell);
      gz++
    ) {
      for (const n of cells.get(`${gx},${gz}`) ?? []) {
        if (seen.has(n)) continue;
        seen.add(n);
        const o = n * 4;
        if (
          x < boxes[o]! - tolerance ||
          x > boxes[o + 2]! + tolerance ||
          z < boxes[o + 1]! - tolerance ||
          z > boxes[o + 3]! + tolerance
        ) {
          continue;
        }
        const b = items[n]!;
        if (pointInBuilding(x, z, b)) {
          if (areas[n]! < bestArea) {
            bestArea = areas[n]!;
            best = n;
          }
        } else if (tolerance > 0) {
          const d = distanceToRing(x, z, b.outline);
          if (d <= nearDist) {
            nearDist = d;
            near = n;
          }
        }
      }
    }
  }
  const pick = best >= 0 ? best : near;
  return pick >= 0 ? items[pick]! : null;
}
