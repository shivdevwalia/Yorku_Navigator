import { makeObstacle, moveCircle, pointInObstacle, segmentSolidIntervals } from './collision';
import type { Obstacle } from './collision';
import { DynamicObstacles } from './dynamicObstacles';
import { SpatialGrid } from './spatialGrid';
import type { Terrain } from './terrain';
import type { Vec2, Vec3, WorldQuery } from './WorldQuery';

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
}

/** Buildings lower than this (bus shelters, sheds, canopies) do not block the player or camera. */
export const MIN_SOLID_HEIGHT = 2.2;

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

  constructor(
    private readonly terrain: Terrain,
    buildings: readonly SolidBuilding[],
    cellSize = 32,
  ) {
    for (const b of buildings) {
      if (b.outline.length < 3) continue;
      if (b.top - terrain.heightAt(b.outline[0]!.x, b.outline[0]!.z) < MIN_SOLID_HEIGHT) continue;
      const holes = (b.holes ?? []).filter((h) => h.length >= 3).map((h) => makeObstacle(h));
      this.obstacles.push(makeObstacle(b.outline, holes));
      this.tops.push(b.top);
      this.bottoms.push(b.bottom ?? -Infinity);
      this.walkBlockers.push(
        b.bottom === undefined ||
          b.bottom - terrain.heightAt(b.outline[0]!.x, b.outline[0]!.z) <= MIN_SOLID_HEIGHT,
      );
      this.ids.push(b.id);
      this.blocksCamera.push(b.blocksCamera !== false);
    }
    this.grid = new SpatialGrid(this.obstacles.length, cellSize);
    this.obstacles.forEach((o, i) => this.grid.insert(i, o.minX, o.minZ, o.maxX, o.maxZ));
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
        if (y0 >= bottom && y0 <= top) t = t0;
        else if (Math.abs(y1 - y0) > 1e-9) {
          // First time the height enters the band, if it does within this interval.
          const edge = y0 > top ? top : bottom;
          const f = (edge - y0) / (y1 - y0);
          if (f >= 0 && f <= 1) t = t0 + f * (t1 - t0);
        }
        if (t !== null) {
          if (t < bestT) bestT = t;
          break;
        }
      }
    }
    return bestT === Infinity ? null : bestT * length;
  }
}
