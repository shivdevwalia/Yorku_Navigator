import { describe, expect, it } from 'vitest';
import {
  makeObstacle,
  moveCircle,
  pointInPolygon,
  pushOutOfObstacle,
  rectObstacle,
  resolvePenetration,
  segmentInsideIntervals,
} from './collision';
import type { Vec2 } from './WorldQuery';

const R = 0.4;
/** Wall along x = 0 (east face), spanning z in [-20, 20], 2 m thick. */
const wall = rectObstacle(-2, -20, 0, 20);

/** Smallest distance from a point to the polygon boundary (0 if inside). */
function distanceToObstacle(pt: Vec2, points: readonly Vec2[]): number {
  if (pointInPolygon(pt, points)) return 0;
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const t = Math.max(
      0,
      Math.min(1, ((pt.x - a.x) * abx + (pt.z - a.z) * abz) / (abx * abx + abz * abz)),
    );
    best = Math.min(best, Math.hypot(pt.x - (a.x + abx * t), pt.z - (a.z + abz * t)));
  }
  return best;
}

describe('pushOutOfObstacle', () => {
  it('returns null when the circle is clear', () => {
    expect(pushOutOfObstacle({ x: 1, z: 0 }, R, wall)).toBeNull();
  });

  it('pushes a penetrating circle out along the wall normal', () => {
    const out = pushOutOfObstacle({ x: 0.1, z: 3 }, R, wall)!;
    expect(out.x).toBeCloseTo(R, 6);
    expect(out.z).toBeCloseTo(3, 6);
  });

  it('pushes a centre that is inside the polygon out through the nearest edge', () => {
    const out = pushOutOfObstacle({ x: -0.3, z: 0 }, R, wall)!;
    expect(out.x).toBeCloseTo(R, 6);
    const west = pushOutOfObstacle({ x: -1.8, z: 0 }, R, wall)!;
    expect(west.x).toBeCloseTo(-2 - R, 6);
  });

  it('works for either winding order', () => {
    const cw = makeObstacle([...wall.points].reverse());
    const out = pushOutOfObstacle({ x: 0.1, z: 3 }, R, cw)!;
    expect(out.x).toBeCloseTo(R, 6);
    const inside = pushOutOfObstacle({ x: -0.3, z: 0 }, R, cw)!;
    expect(inside.x).toBeCloseTo(R, 6);
  });
});

describe('moveCircle: walls', () => {
  it('moves freely when nothing is in the way', () => {
    const out = moveCircle({ x: 5, z: 0 }, { x: 8, z: 2 }, R, [wall]);
    expect(out.x).toBeCloseTo(8, 9);
    expect(out.z).toBeCloseTo(2, 9);
  });

  it('stops at a wall when walking straight into it', () => {
    const out = moveCircle({ x: 3, z: 0 }, { x: -1, z: 0 }, R, [wall]);
    expect(out.x).toBeCloseTo(R, 6);
    expect(out.z).toBeCloseTo(0, 6);
  });

  it('slides along a wall when moving diagonally into it', () => {
    // Heading south-west into a north-south wall: x is blocked, z keeps going.
    const out = moveCircle({ x: 1, z: 0 }, { x: 0, z: 1 }, R, [wall]);
    expect(out.x).toBeCloseTo(R, 6);
    expect(out.z).toBeCloseTo(1, 6);
  });

  it('keeps sliding the full tangential distance over many frames', () => {
    let pos: Vec2 = { x: 2, z: 0 };
    for (let i = 0; i < 60; i++) {
      pos = moveCircle(pos, { x: pos.x - 0.05, z: pos.z + 0.05 }, R, [wall]);
    }
    expect(pos.x).toBeGreaterThanOrEqual(R - 1e-6);
    expect(pos.z).toBeGreaterThan(2.5);
  });
});

describe('moveCircle: corners', () => {
  it('rounds a convex corner instead of snagging', () => {
    // Box with its south-east corner at (0, 0); approach from the east and slide down past the corner.
    const box = rectObstacle(-10, -10, 0, 0);
    let pos: Vec2 = { x: 1, z: -3 };
    for (let i = 0; i < 100; i++) {
      pos = moveCircle(pos, { x: pos.x - 0.02, z: pos.z + 0.05 }, R, [box]);
    }
    expect(pos.z).toBeGreaterThan(1);
    expect(distanceToObstacle(pos, box.points)).toBeGreaterThanOrEqual(R - 1e-6);
  });

  it('settles in a concave (inside) corner without penetrating either wall', () => {
    // An L of two walls forming an inside corner at (0, 0): wall A is x <= 0, wall B is z <= 0 ... open quadrant x>0,z>0.
    const a = rectObstacle(-20, -20, 0, 20);
    const b = rectObstacle(-20, -20, 20, 0);
    let pos: Vec2 = { x: 5, z: 5 };
    for (let i = 0; i < 200; i++) {
      pos = moveCircle(pos, { x: pos.x - 0.1, z: pos.z - 0.1 }, R, [a, b]);
    }
    expect(pos.x).toBeGreaterThanOrEqual(R - 1e-6);
    expect(pos.z).toBeGreaterThanOrEqual(R - 1e-6);
    expect(pos.x).toBeLessThan(R + 0.05);
    expect(pos.z).toBeLessThan(R + 0.05);
  });

  it('slides out of a corner along the free wall', () => {
    const a = rectObstacle(-20, -20, 0, 20);
    const b = rectObstacle(-20, -20, 20, 0);
    const out = moveCircle({ x: R, z: R }, { x: R + 1, z: R - 0.2 }, R, [a, b]);
    expect(out.x).toBeCloseTo(R + 1, 6);
    expect(out.z).toBeGreaterThanOrEqual(R - 1e-6);
  });
});

describe('moveCircle: no tunnelling', () => {
  const thin = rectObstacle(-0.05, -20, 0.05, 20); // 10 cm wall

  it('cannot cross a thin wall in one huge step', () => {
    const out = moveCircle({ x: 2, z: 0 }, { x: -2, z: 0 }, R, [thin]);
    expect(out.x).toBeGreaterThan(0);
  });

  it('cannot cross at running speed (4 m/s) at 60 fps, even at 100x speed', () => {
    for (const speed of [4, 40, 400]) {
      let pos: Vec2 = { x: 3, z: 0 };
      for (let i = 0; i < 200; i++) {
        pos = moveCircle(pos, { x: pos.x - speed / 60, z: pos.z }, R, [thin]);
      }
      expect(pos.x).toBeGreaterThan(0);
      expect(pos.x).toBeCloseTo(0.05 + R, 5);
    }
  });

  it('cannot cross a thin wall approached at an angle', () => {
    let pos: Vec2 = { x: 3, z: -10 };
    for (let i = 0; i < 300; i++) {
      pos = moveCircle(pos, { x: pos.x - 0.3, z: pos.z + 0.1 }, R, [thin]);
    }
    expect(pos.x).toBeGreaterThan(0);
  });

  it('resolves a start that is already inside geometry', () => {
    const out = resolvePenetration({ x: 0, z: 0 }, R, [thin]);
    expect(distanceToObstacle(out, thin.points)).toBeGreaterThanOrEqual(R - 1e-6);
  });
});

describe('segmentInsideIntervals', () => {
  const box = rectObstacle(0, 0, 10, 10);

  it('finds the entry and exit of a crossing segment', () => {
    const [iv] = segmentInsideIntervals({ x: -10, z: 5 }, { x: 20, z: 5 }, box.points);
    expect(iv![0]).toBeCloseTo(1 / 3, 6);
    expect(iv![1]).toBeCloseTo(2 / 3, 6);
  });

  it('reports a segment that starts inside', () => {
    const [iv] = segmentInsideIntervals({ x: 5, z: 5 }, { x: 20, z: 5 }, box.points);
    expect(iv![0]).toBeCloseTo(0, 9);
    expect(iv![1]).toBeCloseTo(1 / 3, 6);
  });

  it('returns nothing for a miss', () => {
    expect(segmentInsideIntervals({ x: -5, z: -5 }, { x: 20, z: -5 }, box.points)).toEqual([]);
  });

  it('handles concave polygons (two separate crossings)', () => {
    const u = makeObstacle([
      { x: 0, z: 0 },
      { x: 9, z: 0 },
      { x: 9, z: 9 },
      { x: 6, z: 9 },
      { x: 6, z: 3 },
      { x: 3, z: 3 },
      { x: 3, z: 9 },
      { x: 0, z: 9 },
    ]);
    const ivs = segmentInsideIntervals({ x: -1, z: 6 }, { x: 10, z: 6 }, u.points);
    expect(ivs).toHaveLength(2);
  });
});
