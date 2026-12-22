import { describe, expect, it } from 'vitest';
import { BIKE_BOOST, BIKE_RADIUS } from '../modes/bike';
import { RealWorld } from '../world/RealWorld';
import { Terrain } from '../world/terrain';
import {
  MAX_FRAME_TIME,
  MAX_SIM_STEP,
  PLAYER_RADIUS,
  RUN_SPEED,
  WALK_SPEED,
  stepVelocity,
  subSteps,
  targetVelocity,
} from './movement';

/** Walk forward (camera yaw 0 → north) for `seconds` at a fixed frame rate, sub-stepping like the controller. */
function walk(fps: number, seconds: number, run = false, world?: RealWorld) {
  let x = 0;
  let z = 0;
  let v = { x: 0, z: 0 };
  const target = targetVelocity({ moveX: 0, moveY: 1, run }, 0);
  const frames = Math.round(seconds * fps);
  for (let f = 0; f < frames; f++) {
    const { count, dt } = subSteps(1 / fps);
    for (let i = 0; i < count; i++) {
      v = stepVelocity(v, target, dt, true);
      const next = { x: x + v.x * dt, z: z + v.z * dt };
      const p = world ? world.resolveCollision({ x, z }, next, PLAYER_RADIUS) : next;
      x = p.x;
      z = p.z;
    }
  }
  return { x, z, dist: Math.hypot(x, z) };
}

describe('subSteps', () => {
  it('splits slow frames into steps no longer than MAX_SIM_STEP', () => {
    expect(subSteps(1 / 60)).toEqual({ count: 1, dt: 1 / 60 });
    expect(subSteps(1 / 30).count).toBe(1);
    const s = subSteps(1 / 10);
    expect(s.count).toBe(3);
    expect(s.dt * s.count).toBeCloseTo(0.1, 12);
    expect(s.dt).toBeLessThanOrEqual(MAX_SIM_STEP + 1e-12);
  });
  it('clamps huge gaps and ignores non-positive deltas', () => {
    const s = subSteps(5);
    expect(s.dt * s.count).toBeCloseTo(MAX_FRAME_TIME, 12);
    expect(subSteps(0).count).toBe(0);
    expect(subSteps(-1).count).toBe(0);
    expect(subSteps(Number.NaN).count).toBe(0);
  });
});

describe('frame-rate independent walking', () => {
  for (const run of [false, true]) {
    it(`covers the same distance at 60/30/15/10 fps (${run ? 'run' : 'jog'})`, () => {
      const ref = walk(60, 4, run).dist;
      // 4 s at full speed minus the short acceleration ramp.
      const speed = run ? RUN_SPEED : WALK_SPEED;
      expect(ref).toBeGreaterThan(speed * 4 - speed * 0.3);
      for (const fps of [30, 15, 10, 5]) {
        expect(Math.abs(walk(fps, 4, run).dist - ref)).toBeLessThan(0.03 * ref);
      }
    });
  }

  it('stays stable against a wall at 10 fps (no tunnelling)', () => {
    const terrain = new Terrain(
      { x0: -100, z0: -100, spacing: 50, width: 5, height: 5 },
      new Float32Array(25),
    );
    // A thin wall 5 m north of the start.
    const wall = [
      { x: -10, z: -5.2 },
      { x: 10, z: -5.2 },
      { x: 10, z: -5 },
      { x: -10, z: -5 },
    ];
    const world = new RealWorld(terrain, [{ id: 'w', outline: wall, top: 10 }]);
    for (const fps of [60, 10]) {
      const p = walk(fps, 4, true, world);
      expect(p.z).toBeGreaterThan(-5 + PLAYER_RADIUS - 1e-6);
    }
  });

  it('a boosted bike (16 m/s) cannot tunnel through a 20 cm wall, even at 4 fps', () => {
    const terrain = new Terrain(
      { x0: -100, z0: -100, spacing: 50, width: 5, height: 5 },
      new Float32Array(25),
    );
    const world = new RealWorld(terrain, [
      {
        id: 'w',
        outline: [
          { x: -10, z: -5.2 },
          { x: 10, z: -5.2 },
          { x: 10, z: -5 },
          { x: -10, z: -5 },
        ],
        top: 10,
      },
    ]);
    expect(BIKE_BOOST).toBeGreaterThanOrEqual(16);
    for (const fps of [60, 30, 4]) {
      let p = { x: 0, z: 0 };
      for (let f = 0; f < fps * 3; f++) {
        const { count, dt } = subSteps(1 / fps);
        for (let i = 0; i < count; i++) {
          p = world.resolveCollision(p, { x: p.x, z: p.z - BIKE_BOOST * dt }, BIKE_RADIUS);
        }
      }
      expect(p.z).toBeGreaterThan(-5 + BIKE_RADIUS - 1e-6);
    }
  });
});
