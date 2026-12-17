import { describe, expect, it } from 'vitest';
import { viewerOf } from './viewer';

const player = { position: { x: 10, z: 20 }, heading: 1 };

describe('viewerOf (MAP-01)', () => {
  it('follows the walker when the drone is not active', () => {
    const v = viewerOf({ player, drone: { active: false, x: 99, z: 99, yaw: 0 }, cameraYaw: 0.5 });
    expect(v).toMatchObject({
      x: 10,
      z: 20,
      heading: 1,
      kind: 'walker',
      cameraYaw: 0.5,
      parked: null,
    });
  });

  it('follows the drone while flying and marks where the character is parked', () => {
    const v = viewerOf({ player, drone: { active: true, x: -40, z: 5, yaw: 0 }, cameraYaw: 0.5 });
    expect(v.kind).toBe('drone');
    expect(v.x).toBe(-40);
    expect(v.z).toBe(5);
    expect(v.cameraYaw).toBe(0);
    expect(Math.abs(v.heading)).toBeCloseTo(Math.PI); // looking north
    expect(v.parked).toEqual({ x: 10, z: 20 });
  });

  it('ignores a non-finite drone position', () => {
    const v = viewerOf({ player, drone: { active: true, x: NaN, z: 0, yaw: 0 }, cameraYaw: 0 });
    expect(v.kind).toBe('walker');
  });
});
