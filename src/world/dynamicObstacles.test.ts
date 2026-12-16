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

describe('RealWorld push-out in tight spots', () => {
  const R = 0.4;
  const terrain = new Terrain(
    { x0: 0, z0: 0, spacing: 10, width: 5, height: 5 },
    new Float32Array(25),
  );
  /** A tall building whose west face is x = 20 (z from 10 to 30). */
  const building = {
    id: 'wall',
    top: 12,
    outline: [
      { x: 20, z: 10 },
      { x: 30, z: 10 },
      { x: 30, z: 30 },
      { x: 20, z: 30 },
    ],
  };
  const distToWall = (p: { x: number; z: number }) => 20 - p.x; // west of the face

  it('a bus pushing the player toward a wall never leaves them inside it', () => {
    const w = new RealWorld(terrain, [building]);
    w.dynamic.add(18.5, 20, 1.3); // bus circle: pushes east, into the wall
    const prev = { x: 19.6, z: 14 };
    const out = w.resolveCollision(prev, { x: 19.6, z: 19.5 }, R);
    expect(distToWall(out)).toBeGreaterThanOrEqual(R - 1e-6);
    expect(w.buildingAt(out.x, out.z)).toBeNull();
  });

  it('squeezed between bus and wall: holds position instead of being shoved into the wall', () => {
    const w = new RealWorld(terrain, [building]);
    w.dynamic.add(18.5, 20, 1.3);
    const prev = { x: 19.6, z: 14 };
    const out = w.resolveCollision(prev, { x: 19.6, z: 19.8 }, R);
    expect(out.x).toBeCloseTo(19.6, 6);
    expect(out.z).toBeCloseTo(14, 6);
    expect(w.dynamic.overlaps(out, R)).toBe(false);
  });

  it('a bus driving onto a player pinned at a wall: wall still wins', () => {
    const w = new RealWorld(terrain, [building]);
    w.dynamic.add(18.7, 20, 1.3);
    const p = { x: 19.6, z: 20 };
    const out = w.resolveCollision(p, p, R);
    expect(distToWall(out)).toBeGreaterThanOrEqual(R - 1e-6);
  });

  it('with room to spare the player is still pushed out sideways of the bus', () => {
    const w = new RealWorld(terrain, [building]);
    w.dynamic.add(10, 20, 1.3);
    const out = w.resolveCollision({ x: 12, z: 20 }, { x: 10.5, z: 20 }, R);
    expect(out.x).toBeGreaterThanOrEqual(11.7 - 1e-6);
    expect(w.dynamic.overlaps(out, R)).toBe(false);
  });

  it('random sweeps beside a wall never end inside a building', () => {
    const w = new RealWorld(terrain, [building]);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 300; k++) {
      w.dynamic.clear();
      w.dynamic.addVehicle(17 + rnd() * 3, 12 + rnd() * 16, rnd() * Math.PI * 2, 4.5, 1.3);
      const prev = { x: 17 + rnd() * 2.6, z: 11 + rnd() * 18 };
      const next = { x: prev.x + (rnd() - 0.5) * 0.4, z: prev.z + (rnd() - 0.5) * 0.4 };
      const start = w.resolveCollision(prev, prev, R); // a legal start
      const out = w.resolveCollision(start, next, R);
      expect(w.buildingAt(out.x, out.z)).toBeNull();
      expect(distToWall(out) >= R - 1e-6 || out.z < 10 - R || out.z > 30 + R).toBe(true);
    }
  });
});
