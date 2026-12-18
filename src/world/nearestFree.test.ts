import { describe, expect, it } from 'vitest';
import { circleOverlaps, nearestFreePoint, rectObstacle } from './collision';
import { RealWorld } from './RealWorld';
import { Terrain } from './terrain';

describe('nearestFreePoint (push-out after a bad teleport)', () => {
  it('returns null when the circle is already clear', () => {
    expect(nearestFreePoint({ x: 50, z: 50 }, 0.45, [rectObstacle(0, 0, 10, 10)])).toBeNull();
  });

  it('leaves a building through the nearest wall', () => {
    const b = rectObstacle(0, 0, 40, 20);
    const p = nearestFreePoint({ x: 30, z: 3 }, 0.45, [b])!;
    expect(p).not.toBeNull();
    expect(circleOverlaps(p, 0.45, [b])).toBe(false);
    // Nearest wall is z = 0 (3 m away), so it ends just north of it.
    expect(p.z).toBeLessThan(0);
    expect(p.z).toBeGreaterThan(-0.6);
    expect(p.x).toBeCloseTo(30, 1);
  });

  it('gets out of two buildings that share a wall', () => {
    const a = rectObstacle(0, 0, 20, 20);
    const b = rectObstacle(20, 0, 40, 20);
    const p = nearestFreePoint({ x: 20.2, z: 10 }, 0.45, [a, b])!;
    expect(circleOverlaps(p, 0.45, [a, b])).toBe(false);
    expect(Math.hypot(p.x - 20.2, p.z - 10)).toBeLessThan(11);
  });

  it('RealWorld.nearestFree only considers walk-blocking footprints', () => {
    const terrain = new Terrain(
      { x0: -500, z0: -500, spacing: 1000, width: 2, height: 2 },
      new Float32Array(4),
    );
    const outline = [
      { x: 0, z: 0 },
      { x: 30, z: 0 },
      { x: 30, z: 30 },
      { x: 0, z: 30 },
    ];
    const world = new RealWorld(terrain, [{ id: 'b', outline, top: 12 }]);
    const p = world.nearestFree({ x: 5, z: 15 }, 0.45)!;
    expect(p.x).toBeLessThan(0);
    expect(world.buildingAt(p.x, p.z)).toBeNull();
    expect(world.nearestFree({ x: -5, z: 15 }, 0.45)).toBeNull();
  });
});
