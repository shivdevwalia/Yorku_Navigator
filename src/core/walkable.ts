/**
 * THE solid-building rules, shared by the 3D world and routing so they cannot drift:
 *
 * - `buildingVolumes` – which volumes a building is made of (outline + courtyards up to its height,
 *   then each `parts` entry; `building=roof` canopies are raised slabs, see `canopyUnderside`).
 *   Used for drawing (`src/world/buildingMesh.ts`), collision (`worldStore.ts` → `RealWorld`) and
 *   routing (`walkBlockingFootprints` below).
 * - `buildingSolids` – those volumes in absolute heights (`top`, `bottom`) from the building base.
 * - `isSolidVolume` / `blocksWalking` – the height tests `RealWorld` and `walkBlockingFootprints`
 *   both apply: a volume counts when it rises `MIN_SOLID_HEIGHT` above the ground, and blocks
 *   walking unless it is an overhang whose underside is higher than that.
 *
 * Also the routing side: is a point inside a wall, how much of a segment runs inside one. Pure
 * logic used by the navgraph clean-up step (`data-pipeline/src/walkable.ts`), the route QA tests
 * and the app (spawn / teleport checks). Bus shelters are replaced by props in the app (by
 * default), so routing leaves them out. Coordinates are local metres (x east, z south).
 */
import type { XZ } from './data';

/** Buildings lower than this (bus shelters, sheds, low canopies) do not block the player or camera. */
export const MIN_SOLID_HEIGHT = 2.2;
/** Old name of `MIN_SOLID_HEIGHT`. */
export const SOLID_MIN_HEIGHT = MIN_SOLID_HEIGHT;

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

/** Height used for a building whose data height is missing or tiny (≤ 0.5 m). */
export const DEFAULT_BUILDING_HEIGHT = 3;

/** A building's height as the world uses it (missing / tiny heights become 3 m). */
export function buildingHeight(height: number): number {
  return height > 0.5 ? height : DEFAULT_BUILDING_HEIGHT;
}

/** Bus shelters (`building=shelter`): drawn and collided as props in the app, not as buildings. */
export function isShelterType(buildingType: string | undefined): boolean {
  return buildingType === 'shelter';
}

/** One volume of a building, heights relative to the building base. */
export interface BuildingVolume<R extends readonly XZ[] = XZ[]> {
  outline: R;
  holes: readonly R[];
  /** Top above the base (m). */
  height: number;
  /** Underside above the base (m); 0 for a volume standing on the ground. */
  minHeight: number;
  /** Set on the building's own outline volume (the first one), not on `parts`. */
  main?: boolean;
}

export interface VolumeSource<R extends readonly XZ[]> {
  outline: R;
  holes?: readonly R[];
  height: number;
  parts?: readonly { outline: R; holes?: readonly R[]; height: number; minHeight?: number }[];
  buildingType?: string;
}

/**
 * The volumes to draw / collide / route around for a building: the main outline (with courtyard
 * holes) up to its height, flagged `main`, then each `parts` entry from its `minHeight` to its own
 * height. A `building=roof` (a canopy over a walkway) is a slab raised on `canopyUnderside`, so
 * people walk under it instead of into a solid block. Parts with < 3 points or ≤ 0.5 m are skipped.
 */
export function buildingVolumes<R extends readonly XZ[]>(b: VolumeSource<R>): BuildingVolume<R>[] {
  const height = buildingHeight(b.height);
  const minHeight = b.buildingType === 'roof' ? canopyUnderside(height) : 0;
  const out: BuildingVolume<R>[] = [
    { outline: b.outline, holes: b.holes ?? [], height, minHeight, main: true },
  ];
  for (const p of b.parts ?? []) {
    if (p.outline.length < 3 || !(p.height > 0.5)) continue;
    out.push({
      outline: p.outline,
      holes: p.holes ?? [],
      height: p.height,
      minHeight: Math.max(0, p.minHeight ?? 0),
    });
  }
  return out;
}

/** A building volume in absolute heights (same frame as the terrain). */
export interface SolidVolume<R extends readonly XZ[] = XZ[]> {
  id: string;
  outline: R;
  holes: readonly R[];
  /** Roof height. */
  top: number;
  /** Underside, for an overhang (`minHeight > 0`); undefined when it stands on the ground. */
  bottom?: number;
}

/** `buildingVolumes` in absolute heights, from the building's `base` (see `footprintBase`). */
export function buildingSolids<R extends readonly XZ[]>(
  b: VolumeSource<R> & { id: string },
  base: number,
): SolidVolume<R>[] {
  return buildingVolumes(b).map((v) => ({
    id: b.id,
    outline: v.outline,
    holes: v.holes,
    top: base + v.height,
    bottom: v.minHeight > 0 ? base + v.minHeight : undefined,
  }));
}

/**
 * A volume counts as solid (for walking and the camera) when its roof is at least
 * `MIN_SOLID_HEIGHT` above `ground`, the terrain height at its first outline point.
 */
export function isSolidVolume(top: number, ground: number): boolean {
  return top - ground >= MIN_SOLID_HEIGHT;
}

/**
 * THE walk-blocking rule (game collision and routing): a solid volume, unless it is an overhang
 * whose underside is more than `MIN_SOLID_HEIGHT` above `ground` (people walk under it).
 */
export function blocksWalking(top: number, bottom: number | undefined, ground: number): boolean {
  return (
    isSolidVolume(top, ground) && (bottom === undefined || bottom - ground <= MIN_SOLID_HEIGHT)
  );
}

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

/** Lowest ground along the outline (vertices and edge midpoints): walls are extruded from here. */
export function footprintBase(outline: readonly XZ[], ground: GroundFn): number {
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
 * The footprints that block walking in the 3D world: `buildingSolids` filtered by `blocksWalking`,
 * exactly as `RealWorld` does. `ground` gives terrain heights (default flat); with the real terrain
 * the result matches the app's collision exactly (asserted on the real data by
 * `solidParity.test.ts`).
 */
export function walkBlockingFootprints(
  buildings: readonly SolidBuildingInput[],
  ground: GroundFn = () => 0,
): Footprint[] {
  const out: Footprint[] = [];
  for (const b of buildings) {
    if (isShelterType(b.buildingType)) continue;
    if (b.outline.length < 3) continue;
    const base = footprintBase(b.outline, ground);
    for (const v of buildingSolids(b, base)) {
      const g0 = ground(v.outline[0]!.x, v.outline[0]!.z);
      if (!blocksWalking(v.top, v.bottom, g0)) continue;
      out.push(makeFootprint(b.id, v.outline, v.holes));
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
