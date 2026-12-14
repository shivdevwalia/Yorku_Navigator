import { makeObstacle, moveCircle, rectObstacle, segmentInsideIntervals } from './collision';
import type { Obstacle } from './collision';
import type { Vec2, Vec3, WorldQuery } from './WorldQuery';

/** A box-like building for the stub world: a 2D footprint extruded to `height` metres. */
export interface StubBuilding {
  readonly name: string;
  readonly obstacle: Obstacle;
  readonly height: number;
  readonly color: string;
}

const p = (x: number, z: number): Vec2 => ({ x, z });

/** A few buildings around the origin to test collision: boxes, an L shape, a thin wall, a courtyard. */
export const STUB_BUILDINGS: readonly StubBuilding[] = [
  { name: 'Block A', obstacle: rectObstacle(10, -12, 28, 6), height: 14, color: '#c9a98a' },
  {
    name: 'L-shaped hall',
    obstacle: makeObstacle([p(-34, 8), p(-14, 8), p(-14, 16), p(-24, 16), p(-24, 30), p(-34, 30)]),
    height: 9,
    color: '#b97a6a',
  },
  { name: 'Thin wall', obstacle: rectObstacle(-10, -30, -9.6, -6), height: 3, color: '#8d8d96' },
  {
    // U-shaped building around a courtyard that opens to the south (+z).
    name: 'Courtyard',
    obstacle: makeObstacle([
      p(14, 22),
      p(38, 22),
      p(38, 46),
      p(32, 46),
      p(32, 30),
      p(20, 30),
      p(20, 46),
      p(14, 46),
    ]),
    height: 11,
    color: '#a9b4c2',
  },
  {
    name: 'Octagon',
    obstacle: makeObstacle(
      Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        return p(-8 + Math.cos(a) * 6, 30 + Math.sin(a) * 6);
      }),
    ),
    height: 6,
    color: '#d9c27a',
  },
];

/** Gentle rolling terrain, ~0 at the origin. Smooth enough that a 3 m mesh grid looks right. */
export function stubGroundHeight(x: number, z: number): number {
  return (
    1.6 * Math.sin(x / 38) * Math.cos(z / 46) +
    0.7 * Math.sin((x + z) / 19) +
    0.5 * Math.cos(z / 13 - x / 29) -
    0.5
  );
}

export class StubWorld implements WorldQuery {
  readonly buildings: readonly StubBuilding[];
  private readonly obstacles: readonly Obstacle[];

  constructor(buildings: readonly StubBuilding[] = STUB_BUILDINGS) {
    this.buildings = buildings;
    this.obstacles = buildings.map((b) => b.obstacle);
  }

  groundHeight(x: number, z: number): number {
    return stubGroundHeight(x, z);
  }

  resolveCollision(prev: Vec2, next: Vec2, radius: number): Vec2 {
    return moveCircle(prev, next, radius, this.obstacles);
  }

  cameraObstruction(from: Vec3, to: Vec3): number | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-9) return null;
    let bestT = Infinity;
    for (const b of this.buildings) {
      const ob = b.obstacle;
      const minX = Math.min(from.x, to.x);
      const maxX = Math.max(from.x, to.x);
      const minZ = Math.min(from.z, to.z);
      const maxZ = Math.max(from.z, to.z);
      if (maxX < ob.minX || minX > ob.maxX || maxZ < ob.minZ || minZ > ob.maxZ) continue;
      const intervals = segmentInsideIntervals(
        { x: from.x, z: from.z },
        { x: to.x, z: to.z },
        ob.points,
      );
      for (const [t0, t1] of intervals) {
        // The segment is over the footprint for t in [t0, t1]; it is blocked wherever it is below
        // the roof. Height along the segment is linear in t, so find the first such t.
        const y0 = from.y + dy * t0;
        const y1 = from.y + dy * t1;
        let t: number | null = null;
        if (y0 <= b.height) t = t0;
        else if (y1 <= b.height) t = t0 + ((y0 - b.height) / (y0 - y1)) * (t1 - t0);
        if (t !== null) {
          bestT = Math.min(bestT, t);
          break;
        }
      }
    }
    return bestT === Infinity ? null : bestT * length;
  }
}
