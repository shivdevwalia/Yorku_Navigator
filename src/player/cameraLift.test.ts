import { describe, expect, it } from 'vitest';
import { RealWorld } from '../world/RealWorld';
import { Terrain } from '../world/terrain';
import {
  CAMERA_COMFORT_DISTANCE,
  CAMERA_DEFAULT_DISTANCE,
  CAMERA_DEFAULT_PITCH,
  CAMERA_MAX_LIFT_PITCH,
  CAMERA_PIVOT_HEIGHT,
  characterOpacity,
  chooseCameraLift,
  limitDistance,
  orbitOffset,
} from './cameraMath';

const flat = new Terrain(
  { x0: -500, z0: -500, spacing: 1000, width: 2, height: 2 },
  new Float32Array(4),
);

/** allowedAt for a camera behind (south of) a player at the origin, like the rig does. */
function allowedAt(world: RealWorld, wanted: number) {
  const piv = { x: 0, y: CAMERA_PIVOT_HEIGHT, z: 0 };
  return (pitch: number) => {
    const off = orbitOffset(0, pitch, wanted);
    const far = { x: piv.x + off.x, y: piv.y + off.y, z: piv.z + off.z };
    return limitDistance(wanted, world.cameraObstruction(piv, far));
  };
}

describe('chooseCameraLift', () => {
  it('keeps the player pitch when the view is clear', () => {
    const r = chooseCameraLift(0.6, 8, () => 8);
    expect(r).toEqual({ lift: 0, distance: 8 });
  });

  it('lifts over a low wall right behind the player instead of collapsing onto the head', () => {
    // 4 m wall 1 m south of the player (between player and camera).
    const world = new RealWorld(flat, [
      {
        id: 'wall',
        outline: [
          { x: -20, z: 1 },
          { x: 20, z: 1 },
          { x: 20, z: 1.5 },
          { x: -20, z: 1.5 },
        ],
        top: 4,
      },
    ]);
    const probe = allowedAt(world, CAMERA_DEFAULT_DISTANCE);
    expect(probe(CAMERA_DEFAULT_PITCH)).toBeLessThan(2); // unlifted: camera in the player's head
    const r = chooseCameraLift(CAMERA_DEFAULT_PITCH, CAMERA_DEFAULT_DISTANCE, probe);
    expect(r.lift).toBeGreaterThan(0);
    expect(r.distance).toBeGreaterThanOrEqual(CAMERA_COMFORT_DISTANCE - 1e-6);
  });

  it('falls back to the farthest view when no lift clears a tall wall', () => {
    const world = new RealWorld(flat, [
      {
        id: 'tower',
        outline: [
          { x: -20, z: 0.6 },
          { x: 20, z: 0.6 },
          { x: 20, z: 3 },
          { x: -20, z: 3 },
        ],
        top: 60,
      },
    ]);
    const probe = allowedAt(world, CAMERA_DEFAULT_DISTANCE);
    const r = chooseCameraLift(CAMERA_DEFAULT_PITCH, CAMERA_DEFAULT_DISTANCE, probe);
    expect(r.distance).toBeGreaterThan(probe(CAMERA_DEFAULT_PITCH));
    expect(CAMERA_DEFAULT_PITCH + r.lift).toBeLessThanOrEqual(CAMERA_MAX_LIFT_PITCH + 1e-9);
  });

  it('never lifts above the maximum pitch', () => {
    const r = chooseCameraLift(1.3, 8, () => 1);
    expect(1.3 + r.lift).toBeLessThanOrEqual(CAMERA_MAX_LIFT_PITCH + 1e-9);
  });
});

describe('canopy obstruction', () => {
  it('finds a canopy between pivot and camera and ignores clear rays', () => {
    const world = new RealWorld(flat, []);
    world.setCanopies([{ x: 0, y: 4, z: 5, r: 2 }]);
    const hit = world.canopyObstruction({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 4, z: 8 });
    expect(hit).not.toBeNull();
    expect(hit!).toBeGreaterThan(2);
    expect(hit!).toBeLessThan(5);
    expect(world.canopyObstruction({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 4, z: -8 })).toBeNull();
  });
  it('a pivot already inside a canopy does not count', () => {
    const world = new RealWorld(flat, []);
    world.setCanopies([{ x: 0, y: 2, z: 0, r: 2 }]);
    expect(world.canopyObstruction({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 6, z: 8 })).toBeNull();
  });
});

describe('characterOpacity', () => {
  it('fades the character out only when the camera is very close', () => {
    expect(characterOpacity(8)).toBe(1);
    expect(characterOpacity(1)).toBe(0);
    const mid = characterOpacity(2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});
