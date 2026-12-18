/**
 * Solid building footprints as the 3D world collides them, for routing checks: is a point inside a
 * wall, how much of a segment runs inside one. Pure logic shared by the navgraph clean-up step
 * (`data-pipeline/src/walkable.ts`), the route QA tests and the app (spawn / teleport checks).
 *
 * The rules mirror `src/world/RealWorld.ts` + `worldStore.ts`: every building volume (the outline
 * with its courtyard holes up to `height`, plus each `parts` entry from `minHeight` up) blocks
 * walking when it rises at least `MIN_SOLID_HEIGHT` above the ground and, for overhangs, its
 * underside is no higher than that. Bus shelters are replaced by props in the app, so they are
 * left out. Coordinates are local metres (x east, z south).
 */
import type { XZ } from './data';

/** Must match `MIN_SOLID_HEIGHT` in src/world/RealWorld.ts. */
export const SOLID_MIN_HEIGHT = 2.2;

export interface SolidVolumeInput {
  outline: readonly XZ[];
  holes?: readonly (readonly XZ[])[];
  /** Top above the building base (m). */
  height: number;
  /** Underside above the building base (m), for overhangs. Default 0. */
  minHeight?: number;
}

export interface SolidBuildingInput {
  id: string;
  outline: readonly XZ[];
  holes?: readonly (readonly XZ[])[];
  height: number;
  parts?: readonly SolidVolumeInput[];
  buildingType?: string;
}

export interface Footprint {
  /** Building id. */
  id: string;
  outline: XZ[];
  holes: XZ[][];
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export type GroundFn = (x: number, z: number) => number;

/** Thickness (m) of a canopy slab (`building=roof`). */
export const CANOPY_THICKNESS = 1;
/** Lowest canopy underside (m above the base): clear of the player's head even on a slope. */
export const CANOPY_MIN_UNDERSIDE = 3;

/**
 * Underside (m above the base) of a `building=roof` canopy of the given height: the slab is the top
 * `CANOPY_THICKNESS` metres, never lower than `CANOPY_MIN_UNDERSIDE`. A roof too low for that
 * (under 3.3 m) stays a plain volume (0).
 */
export function canopyUnderside(height: number): number {
  if (height < CANOPY_MIN_UNDERSIDE + 0.3) return 0;
  return Math.max(CANOPY_MIN_UNDERSIDE, height - CANOPY_THICKNESS);
}

/** Lowest ground along the outline (vertices and edge midpoints), like `footprintBase` in the app. */
function footprintBase(outline: readonly XZ[], ground: GroundFn): number {
  let lo = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!;
    const q = outline[(i + 1) % outline.length]!;
    lo = Math.min(lo, ground(p.x, p.z), ground((p.x + q.x) / 2, (p.z + q.z) / 2));
  }
  return Number.isFinite(lo) ? lo : 0;
}

function makeFootprint(
  id: string,
  outline: readonly XZ[],
  holes: readonly (readonly XZ[])[],
): Footprint {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const p of outline) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return {
    id,
    outline: outline.map((p) => ({ x: p.x, z: p.z })),
    holes: holes.filter((h) => h.length >= 3).map((h) => h.map((p) => ({ x: p.x, z: p.z }))),
    minX,
    minZ,
    maxX,
    maxZ,
  };
}

/**
 * The footprints that block walking in the 3D world. `ground` gives terrain heights (default flat);
 * with the real terrain the result matches the app's collision exactly.
 */
export function walkBlockingFootprints(
  buildings: readonly SolidBuildingInput[],
  ground: GroundFn = () => 0,
): Footprint[] {
  const out: Footprint[] = [];
  for (const b of buildings) {
    if (b.buildingType === 'shelter') continue;
    if (b.outline.length < 3) continue;
    const base = footprintBase(b.outline, ground);
    const height = b.height > 0.5 ? b.height : 3;
    const volumes: SolidVolumeInput[] = [
      {
        outline: b.outline,
        holes: b.holes ?? [],
        height,
        // Canopies (`building=roof`) are raised slabs: see `canopyUnderside`.
        minHeight: b.buildingType === 'roof' ? canopyUnderside(height) : 0,
      },
      ...(b.parts ?? []).filter((p) => p.outline.length >= 3 && p.height > 0.5),
    ];
    for (const v of volumes) {
      const g0 = ground(v.outline[0]!.x, v.outline[0]!.z);
      if (base + v.height - g0 < SOLID_MIN_HEIGHT) continue;
      const minH = Math.max(0, v.minHeight ?? 0);
      if (minH > 0 && base + minH - g0 > SOLID_MIN_HEIGHT) continue; // high overhang: walk under it
      out.push(makeFootprint(b.id, v.outline, v.holes ?? []));
    }
  }
  return out;
}

function pointInRing(x: number, z: number, ring: readonly XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function ringDistance(x: number, z: number, ring: readonly XZ[]): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
    if (d < best) best = d;
  }
  return best;
}

/** Inside the outline and outside every hole. */
export function inFootprint(x: number, z: number, f: Footprint): boolean {
  if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) return false;
  if (!pointInRing(x, z, f.outline)) return false;
  for (const h of f.holes) if (pointInRing(x, z, h)) return false;
  return true;
}

/** Distance from a point inside the footprint to its nearest wall (outline or hole). */
function depthIn(x: number, z: number, f: Footprint): number {
  let d = ringDistance(x, z, f.outline);
  for (const h of f.holes) d = Math.min(d, ringDistance(x, z, h));
  return d;
}

/** Spatial index over solid footprints with point / segment queries. */
export class SolidIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly stamp: Int32Array;
  private query = 0;

  constructor(
    readonly footprints: readonly Footprint[],
    private readonly cellSize = 20,
  ) {
    this.stamp = new Int32Array(footprints.length);
    footprints.forEach((f, i) => {
      const c0 = Math.floor(f.minX / cellSize);
      const c1 = Math.floor(f.maxX / cellSize);
      const r0 = Math.floor(f.minZ / cellSize);
      const r1 = Math.floor(f.maxZ / cellSize);
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const k = this.key(c, r);
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
    });
  }

  private key(c: number, r: number): number {
    return (r + 4096) * 8192 + (c + 4096);
  }

  /** Footprints whose bounding box may contain points near (x, z). */
  private near(x: number, z: number): readonly number[] {
    return (
      this.cells.get(this.key(Math.floor(x / this.cellSize), Math.floor(z / this.cellSize))) ?? []
    );
  }

  /** The footprint containing the point, or null. */
  at(x: number, z: number): Footprint | null {
    for (const i of this.near(x, z)) {
      const f = this.footprints[i]!;
      if (inFootprint(x, z, f)) return f;
    }
    return null;
  }

  /** How far (m) the point is inside a solid footprint (0 when outside). */
  depth(x: number, z: number): number {
    let best = 0;
    for (const i of this.near(x, z)) {
      const f = this.footprints[i]!;
      if (inFootprint(x, z, f)) best = Math.max(best, depthIn(x, z, f));
    }
    return best;
  }

  /** Distance (m) from an outside point to the nearest solid wall within `maxDistance` (else Infinity). */
  clearance(x: number, z: number, maxDistance = 5): number {
    if (this.depth(x, z) > 0) return 0;
    const q = ++this.query;
    let best = Infinity;
    const c0 = Math.floor((x - maxDistance) / this.cellSize);
    const c1 = Math.floor((x + maxDistance) / this.cellSize);
    const r0 = Math.floor((z - maxDistance) / this.cellSize);
    const r1 = Math.floor((z + maxDistance) / this.cellSize);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        for (const i of this.cells.get(this.key(c, r)) ?? []) {
          if (this.stamp[i] === q) continue;
          this.stamp[i] = q;
          const f = this.footprints[i]!;
          if (
            x < f.minX - maxDistance ||
            x > f.maxX + maxDistance ||
            z < f.minZ - maxDistance ||
            z > f.maxZ + maxDistance
          )
            continue;
          best = Math.min(best, ringDistance(x, z, f.outline));
          for (const h of f.holes) best = Math.min(best, ringDistance(x, z, h));
        }
      }
    return best <= maxDistance ? best : Infinity;
  }

  /**
   * Metres of the segment that run deeper than `minDepth` inside a solid footprint, sampled every
   * `step` metres. A route grazing a wall by less than `minDepth` is walkable (the player slides).
   */
  insideLength(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    minDepth = 0.5,
    step = 0.25,
  ): number {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-9) return 0;
    const n = Math.max(1, Math.ceil(len / step));
    const piece = len / n;
    let inside = 0;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (this.depth(ax + (bx - ax) * t, az + (bz - az) * t) > minDepth) inside += piece;
    }
    return inside;
  }

  /** Deepest point (m) of the segment inside a solid footprint. */
  maxDepth(ax: number, az: number, bx: number, bz: number, step = 0.25): number {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / step));
    let best = 0;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      best = Math.max(best, this.depth(ax + (bx - ax) * t, az + (bz - az) * t));
    }
    return best;
  }
}
