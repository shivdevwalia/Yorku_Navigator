/**
 * Spatial lookup of what the ground is made of at a point: walkway / road ribbons first, then land
 * use polygons, otherwise grass. Also gives the distance to the nearest road. Built once from the
 * world data; queries allocate nothing.
 */
import { SpatialGrid } from '../world/spatialGrid';
import type { LandusePolygon, NavPath } from '../world/worldData';
import { SURFACES, surfaceForLanduse, surfaceForPathKind } from './surfaces';
import type { Surface } from './surfaces';

/**
 * Ribbon half width (m) and draw priority per path kind, mirroring `PATH_STYLE` in
 * `world/groundLayers.ts`. Copied rather than imported so the audio chunk doesn't pull in three.js.
 */
const PATH_WIDTH_LIFT: Record<string, readonly [number, number]> = {
  road: [7, 0.1],
  service: [5, 0.11],
  cycleway: [2.4, 0.12],
  path: [2.2, 0.125],
  sidewalk: [2, 0.13],
  footway: [2.5, 0.135],
  connector: [2, 0.14],
  steps: [2.5, 0.15],
  crossing: [4, 0.155],
};
const DEFAULT_WIDTH_LIFT: readonly [number, number] = [2.5, 0.135];
const ROAD_KINDS = new Set(['road', 'service']);

export interface SurfaceSource {
  paths: readonly NavPath[];
  landuse: readonly LandusePolygon[];
}

function pointInRing(ring: Float64Array, x: number, z: number): boolean {
  let inside = false;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i * 2]!;
    const zi = ring[i * 2 + 1]!;
    const xj = ring[j * 2]!;
    const zj = ring[j * 2 + 1]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function toFlat(ring: readonly { x: number; z: number }[]): Float64Array {
  const a = new Float64Array(ring.length * 2);
  ring.forEach((p, i) => {
    a[i * 2] = p.x;
    a[i * 2 + 1] = p.z;
  });
  return a;
}

function distToSegment(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}

export class SurfaceMap {
  private readonly segs: Float32Array; // ax, az, bx, bz, halfWidth, lift per segment
  private readonly segSurface: Uint8Array;
  private readonly segRoad: Uint8Array;
  private readonly segGrid: SpatialGrid;
  private readonly outlines: Float64Array[] = [];
  private readonly holes: Float64Array[][] = [];
  private readonly polySurface: Uint8Array;
  private readonly polyGrid: SpatialGrid;
  private readonly scratch: number[] = [];

  constructor(src: SurfaceSource) {
    let count = 0;
    for (const p of src.paths) if (p.layer >= 0) count += Math.max(0, p.pts.length / 2 - 1);
    this.segs = new Float32Array(count * 6);
    this.segSurface = new Uint8Array(count);
    this.segRoad = new Uint8Array(count);
    this.segGrid = new SpatialGrid(count, 24);
    let n = 0;
    for (const p of src.paths) {
      if (p.layer < 0) continue; // tunnels
      const [width, lift] = PATH_WIDTH_LIFT[p.kind] ?? DEFAULT_WIDTH_LIFT;
      const hw = width / 2;
      const surf = SURFACES.indexOf(surfaceForPathKind(p.kind));
      const road = ROAD_KINDS.has(p.kind) ? 1 : 0;
      for (let i = 0; i + 3 < p.pts.length; i += 2) {
        const ax = p.pts[i]!;
        const az = p.pts[i + 1]!;
        const bx = p.pts[i + 2]!;
        const bz = p.pts[i + 3]!;
        const o = n * 6;
        this.segs[o] = ax;
        this.segs[o + 1] = az;
        this.segs[o + 2] = bx;
        this.segs[o + 3] = bz;
        this.segs[o + 4] = hw;
        this.segs[o + 5] = lift;
        this.segSurface[n] = surf;
        this.segRoad[n] = road;
        this.segGrid.insert(
          n,
          Math.min(ax, bx) - hw,
          Math.min(az, bz) - hw,
          Math.max(ax, bx) + hw,
          Math.max(az, bz) + hw,
        );
        n++;
      }
    }

    this.polySurface = new Uint8Array(src.landuse.length);
    this.polyGrid = new SpatialGrid(src.landuse.length, 48);
    src.landuse.forEach((poly, idx) => {
      this.outlines.push(toFlat(poly.outline));
      this.holes.push(poly.holes.map(toFlat));
      this.polySurface[idx] = SURFACES.indexOf(surfaceForLanduse(poly.kind));
      let x0 = Infinity;
      let z0 = Infinity;
      let x1 = -Infinity;
      let z1 = -Infinity;
      for (const p of poly.outline) {
        x0 = Math.min(x0, p.x);
        z0 = Math.min(z0, p.z);
        x1 = Math.max(x1, p.x);
        z1 = Math.max(z1, p.z);
      }
      if (x0 <= x1) this.polyGrid.insert(idx, x0, z0, x1, z1);
    });
  }

  /** Base surface (without season) under (x, z). */
  surfaceAt(x: number, z: number): Surface {
    const list = this.scratch;
    list.length = 0;
    this.segGrid.query(x, z, x, z, list);
    let best = -1;
    let bestLift = -Infinity;
    for (const id of list) {
      const o = id * 6;
      const lift = this.segs[o + 5]!;
      if (lift <= bestLift) continue;
      const d = distToSegment(
        x,
        z,
        this.segs[o]!,
        this.segs[o + 1]!,
        this.segs[o + 2]!,
        this.segs[o + 3]!,
      );
      if (d <= this.segs[o + 4]!) {
        best = id;
        bestLift = lift;
      }
    }
    if (best >= 0) return SURFACES[this.segSurface[best]!]!;

    list.length = 0;
    this.polyGrid.query(x, z, x, z, list);
    let top = -1; // later polygons draw over earlier ones
    for (const id of list) {
      if (id > top && pointInRing(this.outlines[id]!, x, z)) {
        if (!this.holes[id]!.some((h) => pointInRing(h, x, z))) top = id;
      }
    }
    return top >= 0 ? SURFACES[this.polySurface[top]!]! : 'grass';
  }

  /** Distance (m) to the nearest road / service road within `maxDist`, else `maxDist`. */
  nearestRoadDistance(x: number, z: number, maxDist: number): number {
    const list = this.scratch;
    list.length = 0;
    this.segGrid.query(x - maxDist, z - maxDist, x + maxDist, z + maxDist, list);
    let best = maxDist;
    for (const id of list) {
      if (!this.segRoad[id]) continue;
      const o = id * 6;
      const d = distToSegment(
        x,
        z,
        this.segs[o]!,
        this.segs[o + 1]!,
        this.segs[o + 2]!,
        this.segs[o + 3]!,
      );
      if (d < best) best = d;
    }
    return best;
  }
}
