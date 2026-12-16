import { describe, expect, it } from 'vitest';
import { DynamicObstacles } from './dynamicObstacles';
import { RealWorld } from './RealWorld';
import { Terrain } from './terrain';

describe('DynamicObstacles', () => {
  it('pushes a circle out of an overlapping obstacle and ignores far ones', () => {
    const d = new DynamicObstacles();
    d.add(0, 0, 2);
    const out = d.pushOut({ x: 1, z: 0 }, 0.5);
    expect(out.x).toBeCloseTo(2.5, 6);
    expect(out.z).toBeCloseTo(0, 6);
    expect(d.pushOut({ x: 10, z: 0 }, 0.5)).toEqual({ x: 10, z: 0 });
  });

  it('clear() empties it', () => {
    const d = new DynamicObstacles();
    d.add(0, 0, 2);
    d.clear();
    expect(d.pushOut({ x: 0.1, z: 0 }, 0.5)).toEqual({ x: 0.1, z: 0 });
  });

  it('a bus (several circles) blocks walking across its body', () => {
    const d = new DynamicObstacles();
    d.addVehicle(0, 0, 0, 4.5, 1.5); // bus facing +z, 9 m long
    expect(d.count).toBeGreaterThanOrEqual(3);
    // Player walks from the west side toward the middle of the bus.
    const out = d.pushOut({ x: -0.5, z: 3 }, 0.4);
    expect(Math.hypot(out.x, out.z - 3)).toBeGreaterThan(0.5);
    expect(Math.abs(out.x)).toBeGreaterThanOrEqual(1.8 - 1e-6);
  });

  it('RealWorld.resolveCollision applies the dynamic obstacles; static grid untouched', () => {
    const terrain = new Terrain(
      { x0: 0, z0: 0, spacing: 10, width: 5, height: 5 },
      new Float32Array(25),
    );
    const w = new RealWorld(terrain, []);
    expect(w.resolveCollision({ x: 25, z: 20 }, { x: 21, z: 20 }, 0.4)).toEqual({ x: 21, z: 20 });
    w.dynamic.add(20, 20, 2);
    const out = w.resolveCollision({ x: 25, z: 20 }, { x: 21, z: 20 }, 0.4);
    expect(out.x).toBeGreaterThanOrEqual(22.4 - 1e-6);
  });
});
