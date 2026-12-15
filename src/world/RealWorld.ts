import { makeObstacle, moveCircle, pointInPolygon, segmentInsideIntervals } from './collision';
import type { Obstacle } from './collision';
import { SpatialGrid } from './spatialGrid';
import type { Terrain } from './terrain';
import type { Vec2, Vec3, WorldQuery } from './WorldQuery';

/** What `RealWorld` needs to know about a building: a footprint and its roof height (absolute y). */
export interface SolidBuilding {
  id: string;
  outline: readonly Vec2[];
  /** Roof height in metres (same frame as terrain heights). */
  top: number;
  /** False for thin props (lamp posts): they stop the player but never pull the camera in. Default true. */
  blocksCamera?: boolean;
}

/** Buildings lower than this (bus shelters, sheds, canopies) do not block the player or camera. */
export const MIN_SOLID_HEIGHT = 2.2;

/** The real campus as a `WorldQuery`: bilinear terrain heights plus building footprints in a grid. */
export class RealWorld implements WorldQuery {
  private readonly obstacles: Obstacle[] = [];
  private readonly tops: number[] = [];
  private readonly ids: string[] = [];
  private readonly blocksCamera: boolean[] = [];
  private readonly grid: SpatialGrid;
  private readonly scratch: number[] = [];

  constructor(
    private readonly terrain: Terrain,
    buildings: readonly SolidBuilding[],
    cellSize = 32,
  ) {
    for (const b of buildings) {
      if (b.outline.length < 3) continue;
      if (b.top - terrain.heightAt(b.outline[0]!.x, b.outline[0]!.z) < MIN_SOLID_HEIGHT) continue;
      this.obstacles.push(makeObstacle(b.outline));
      this.tops.push(b.top);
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
      if (pointInPolygon({ x, z }, o.points)) return this.ids[i]!;
    }
    return null;
  }

  resolveCollision(prev: Vec2, next: Vec2, radius: number): Vec2 {
    const m = radius + 0.5;
    const ids = this.grid.query(
      Math.min(prev.x, next.x) - m,
      Math.min(prev.z, next.z) - m,
      Math.max(prev.x, next.x) + m,
      Math.max(prev.z, next.z) + m,
      ((this.scratch.length = 0), this.scratch),
    );
    if (ids.length === 0) return { x: next.x, z: next.z };
    return moveCircle(
      prev,
      next,
      radius,
      ids.map((i) => this.obstacles[i]!),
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
      for (const [t0, t1] of segmentInsideIntervals(a, b, ob.points)) {
        // Height along the segment is linear in t; blocked wherever it is below the roof.
        const y0 = from.y + dy * t0;
        const y1 = from.y + dy * t1;
        let t: number | null = null;
        if (y0 <= top) t = t0;
        else if (y1 <= top) t = t0 + ((y0 - top) / (y0 - y1)) * (t1 - t0);
        if (t !== null) {
          if (t < bestT) bestT = t;
          break;
        }
      }
    }
    return bestT === Infinity ? null : bestT * length;
  }
}
