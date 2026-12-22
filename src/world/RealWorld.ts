import {
  closestPointOnSegment,
  makeObstacle,
  moveCircle,
  nearestFreePoint,
  pointInObstacle,
  segmentSolidIntervals,
} from './collision';
import type { Obstacle } from './collision';
import { blocksWalking, isSolidVolume, MIN_SOLID_HEIGHT } from '../core/walkable';
import { DynamicObstacles } from './dynamicObstacles';
import { SpatialGrid } from './spatialGrid';
import type { Terrain } from './terrain';
import type { CameraHit, Vec2, Vec3, WorldQuery } from './WorldQuery';

/** What `RealWorld` needs to know about a building: a footprint and its roof height (absolute y). */
export interface SolidBuilding {
  id: string;
  outline: readonly Vec2[];
  /** Courtyards: not solid. */
  holes?: readonly (readonly Vec2[])[];
  /** Roof height in metres (same frame as terrain heights). */
  top: number;
  /** False for thin props (lamp posts): they stop the player but never pull the camera in. Default true. */
  blocksCamera?: boolean;
  /**
   * Underside in metres (same frame) for an overhang that hangs above the ground. Overhangs
   * higher than the player's head do not block walking; the camera still hits them.
   */
  bottom?: number;
  /** Open passages through the footprint (convex rings): not solid (see core/passage.ts). */
  cuts?: readonly (readonly Vec2[])[];
}

/** A tree canopy for the camera: a sphere (centre and radius, metres, same frame). */
export interface Canopy {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** Buildings lower than this do not block the player or camera (shared with routing). */
export { MIN_SOLID_HEIGHT };

/** The real campus as a `WorldQuery`: bilinear terrain heights plus building footprints in a grid. */
export class RealWorld implements WorldQuery {
  private readonly obstacles: Obstacle[] = [];
  private readonly tops: number[] = [];
  private readonly bottoms: number[] = [];
  /** Grid ids of obstacles that block walking (everything except high overhangs). */
  private readonly walkBlockers: boolean[] = [];
  private readonly ids: string[] = [];
  private readonly blocksCamera: boolean[] = [];
  private readonly grid: SpatialGrid;
  private readonly scratch: number[] = [];
  /** Moving obstacles (buses, cars), updated every frame by the ambient-life layer. */
  readonly dynamic = new DynamicObstacles();
  private canopies: readonly Canopy[] = [];
  private canopyGrid: SpatialGrid | null = null;

  constructor(
    private readonly terrain: Terrain,
    buildings: readonly SolidBuilding[],
    cellSize = 32,
  ) {
    for (const b of buildings) {
      if (b.outline.length < 3) continue;
      // Same rules as routing (`walkBlockingFootprints` in core/walkable.ts).
      const g0 = terrain.heightAt(b.outline[0]!.x, b.outline[0]!.z);
      if (!isSolidVolume(b.top, g0)) continue;
      const holes = (b.holes ?? []).filter((h) => h.length >= 3).map((h) => makeObstacle(h));
      this.obstacles.push(makeObstacle(b.outline, holes, b.cuts));
      this.tops.push(b.top);
      this.bottoms.push(b.bottom ?? -Infinity);
      this.walkBlockers.push(blocksWalking(b.top, b.bottom, g0));
      this.ids.push(b.id);
      this.blocksCamera.push(b.blocksCamera !== false);
    }
    this.grid = new SpatialGrid(this.obstacles.length, cellSize);
    this.obstacles.forEach((o, i) => this.grid.insert(i, o.minX, o.minZ, o.maxX, o.maxZ));
  }

  /** Tree canopies the camera should not sit inside or look through (see `canopyObstruction`). */
  setCanopies(canopies: readonly Canopy[]): void {
    this.canopies = canopies;
    const grid = new SpatialGrid(canopies.length, 16);
    canopies.forEach((c, i) => grid.insert(i, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r));
    this.canopyGrid = canopies.length > 0 ? grid : null;
  }

  canopyObstruction(from: Vec3, to: Vec3): number | null {
    const grid = this.canopyGrid;
    if (!grid) return null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    if (len2 < 1e-12) return null;
    const ids = grid.query(
      Math.min(from.x, to.x),
      Math.min(from.z, to.z),
      Math.max(from.x, to.x),
      Math.max(from.z, to.z),
      ((this.scratch.length = 0), this.scratch),
    );
    let best = Infinity;
    for (const i of ids) {
      const c = this.canopies[i]!;
      // Ray–sphere: |from + t·d − c|² = r², t in [0, 1].
      const fx = from.x - c.x;
      const fy = from.y - c.y;
      const fz = from.z - c.z;
      const b = fx * dx + fy * dy + fz * dz;
      const cc = fx * fx + fy * fy + fz * fz - c.r * c.r;
      if (cc <= 0) {
        best = 0; // the pivot itself is inside a canopy: nothing to avoid
        continue;
      }
      const disc = b * b - len2 * cc;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / len2;
      if (t >= 0 && t <= 1 && t < best) best = t;
    }
    if (best === 0) return null;
    return best === Infinity ? null : best * Math.sqrt(len2);
  }

  /** Nearest spot clear of every walk-blocking footprint, or null if `p` is already clear. */
  nearestFree(p: Vec2, radius: number): Vec2 | null {
    const m = 90;
    const ids = this.grid.query(p.x - m, p.z - m, p.x + m, p.z + m, []);
    const blockers = ids.filter((i) => this.walkBlockers[i]).map((i) => this.obstacles[i]!);
    if (blockers.length === 0) return null;
    return nearestFreePoint(p, radius, blockers);
  }

  groundHeight(x: number, z: number): number {
    return this.terrain.heightAt(x, z);
  }

  /** Id of the solid building covering the point, if any. */
  buildingAt(x: number, z: number): string | null {
    const near = this.grid.query(x, z, x, z, []);
    for (const i of near) {
      const o = this.obstacles[i]!;
      if (x < o.minX || x > o.maxX || z < o.minZ || z > o.maxZ) continue;
      if (this.walkBlockers[i] && pointInObstacle({ x, z }, o)) return this.ids[i]!;
    }
    return null;
  }

  /**
   * Walls win over vehicles: the push-out from a bus or car is resolved against the buildings again,
   * so it can never leave the circle inside a wall. If the player is squeezed between a vehicle and
   * a wall (no spot is clear of both), they stay where they were instead of being shoved into the
   * wall. A vehicle driving over a player who is already overlapping it never traps them: the
   * static-safe push-out is used.
   */
  resolveCollision(prev: Vec2, next: Vec2, radius: number): Vec2 {
    const out = this.resolveStatic(prev, next, radius);
    const dyn = this.dynamic;
    if (dyn.count === 0 || !dyn.overlaps(out, radius)) return out;
    const pushed = dyn.pushOut(out, radius);
    const fixed = this.resolveStatic(pushed, pushed, radius);
    if (!dyn.overlaps(fixed, radius)) return fixed;
    // Squeezed between a vehicle and a wall: hold position if that is clear of the vehicle.
    const stay = this.resolveStatic(prev, prev, radius);
    return dyn.overlaps(stay, radius) ? fixed : stay;
  }

  private resolveStatic(prev: Vec2, next: Vec2, radius: number): Vec2 {
    const m = radius + 0.5;
    const ids = this.grid.query(
      Math.min(prev.x, next.x) - m,
      Math.min(prev.z, next.z) - m,
      Math.max(prev.x, next.x) + m,
      Math.max(prev.z, next.z) + m,
      ((this.scratch.length = 0), this.scratch),
    );
    const blockers = ids.filter((i) => this.walkBlockers[i]);
    if (blockers.length === 0) return { x: next.x, z: next.z };
    return moveCircle(
      prev,
      next,
      radius,
      blockers.map((i) => this.obstacles[i]!),
    );
  }

  cameraObstruction(from: Vec3, to: Vec3): number | null {
    return this.cameraHit(from, to)?.distance ?? null;
  }

  /**
   * Like `cameraObstruction`, plus the unit normal of the surface hit (pointing back out of the
   * solid, against the segment): a wall's horizontal normal, or ±y for a roof / underside. The drone
   * slides along it.
   */
  cameraHit(from: Vec3, to: Vec3): CameraHit | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-9) return null;
    const ids = this.grid.query(
      Math.min(from.x, to.x),
      Math.min(from.z, to.z),
      Math.max(from.x, to.x),
      Math.max(from.z, to.z),
      ((this.scratch.length = 0), this.scratch),
    );
    let bestT = Infinity;
    let bestI = -1;
    /** 0: entered through a wall; +1: down through a roof; −1: up through an underside. */
    let bestVert = 0;
    const a = { x: from.x, z: from.z };
    const b = { x: to.x, z: to.z };
    for (const i of ids) {
      if (!this.blocksCamera[i]) continue;
      const ob = this.obstacles[i]!;
      const top = this.tops[i]!;
      const bottom = this.bottoms[i]!;
      for (const [t0, t1] of segmentSolidIntervals(a, b, ob)) {
        // Height along the segment is linear in t; blocked wherever it is within [bottom, top].
        const y0 = from.y + dy * t0;
        const y1 = from.y + dy * t1;
        let t: number | null = null;
        let vert = 0;
        if (y0 >= bottom && y0 <= top) t = t0;
        else if (Math.abs(y1 - y0) > 1e-9) {
          // First time the height enters the band, if it does within this interval.
          const edge = y0 > top ? top : bottom;
          const f = (edge - y0) / (y1 - y0);
          if (f >= 0 && f <= 1) {
            t = t0 + f * (t1 - t0);
            vert = y0 > top ? 1 : -1;
          }
        }
        if (t !== null) {
          if (t < bestT) {
            bestT = t;
            bestI = i;
            bestVert = vert;
          }
          break;
        }
      }
    }
    if (bestI < 0) return null;
    const distance = bestT * length;
    if (bestVert !== 0) return { distance, normal: { x: 0, y: bestVert, z: 0 } };
    const p = { x: from.x + dx * bestT, z: from.z + dz * bestT };
    const n = boundaryNormal(this.obstacles[bestI]!, p, dx, dz);
    return { distance, normal: { x: n.x, y: 0, z: n.z } };
  }

  /** True if `p` is inside a camera-blocking solid (within its footprint and its height band). */
  insideCameraSolid(p: Vec3): boolean {
    const ids = this.grid.query(p.x, p.z, p.x, p.z, ((this.scratch.length = 0), this.scratch));
    for (const i of ids) {
      if (!this.blocksCamera[i]) continue;
      if (p.y < this.bottoms[i]! || p.y > this.tops[i]!) continue;
      const o = this.obstacles[i]!;
      if (p.x < o.minX || p.x > o.maxX || p.z < o.minZ || p.z > o.maxZ) continue;
      if (pointInObstacle({ x: p.x, z: p.z }, o)) return true;
    }
    return false;
  }
}

/**
 * Outward unit normal of the boundary edge (outline, courtyard or passage wall) where a horizontal
 * ray along (dx, dz) enters the solid at `p`: the nearest edge that faces the ray (outward normal
 * against the ray), so a ray clipping a corner gets the face it actually crossed.
 */
function boundaryNormal(ob: Obstacle, p: Vec2, dx: number, dz: number): Vec2 {
  let best = Infinity;
  let bestAny = Infinity;
  let n = { x: -dx, z: -dz };
  let nAny = n;
  const consider = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => {
    const q = closestPointOnSegment(p, { x: ax, z: az }, { x: bx, z: bz });
    const d2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
    if (d2 < bestAny) {
      bestAny = d2;
      nAny = { x: nx, z: nz };
    }
    if (nx * dx + nz * dz < 0 && d2 < best) {
      best = d2;
      n = { x: nx, z: nz };
    }
  };
  if (ob.walls) {
    for (const w of ob.walls) consider(w.ax, w.az, w.bx, w.bz, w.nx, w.nz);
  } else {
    const ring = (r: Obstacle, sgn: number) => {
      const pts = r.points;
      for (let i = 0; i < pts.length; i++) {
        const u = pts[i]!;
        const v = pts[(i + 1) % pts.length]!;
        const ex = v.x - u.x;
        const ez = v.z - u.z;
        const len = Math.hypot(ex, ez);
        if (len < 1e-9) continue;
        // For positive shoelace area the outward normal of edge (ex, ez) is (ez, −ex) / len.
        consider(u.x, u.z, v.x, v.z, (sgn * ez) / len, (-sgn * ex) / len);
      }
    };
    ring(ob, ob.winding);
    // A courtyard's edges face into the courtyard: the opposite way round from the outline.
    for (const h of ob.holes ?? []) ring(h, -h.winding);
  }
  if (best === Infinity) n = nAny;
  const len = Math.hypot(n.x, n.z) || 1;
  return { x: n.x / len, z: n.z / len };
}
