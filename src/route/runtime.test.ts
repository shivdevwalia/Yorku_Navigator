import { afterEach, describe, expect, it } from 'vitest';
import { cameraYawBehind, requestCameraSnap, takeCameraSnap, teleport } from './runtime';

afterEach(() => {
  teleport.request = null;
  teleport.cameraSnap = false;
  teleport.cameraYaw = null;
});

describe('teleport camera snap', () => {
  it('puts the camera behind the player', () => {
    // Player faces east (π/2): the camera orbits to the west side, yaw 3π/2.
    expect(cameraYawBehind(Math.PI / 2)).toBeCloseTo((3 * Math.PI) / 2, 9);
  });

  it('nothing pending: no snap', () => {
    expect(takeCameraSnap(0)).toBeNull();
  });

  it('hands the requested yaw to the follow camera once, unwrapped next to its current yaw', () => {
    requestCameraSnap({ x: 1, z: 2, heading: 0, cameraYaw: cameraYawBehind(0) });
    // Current yaw is a few turns round: the snap lands on the same direction without a full spin.
    const cur = 4 * Math.PI + 3;
    const s = takeCameraSnap(cur)!;
    expect(s.yaw).not.toBeNull();
    expect(Math.abs(s.yaw! - cur)).toBeLessThanOrEqual(Math.PI + 1e-9);
    expect(Math.cos(s.yaw!)).toBeCloseTo(Math.cos(Math.PI), 9);
    expect(Math.sin(s.yaw!)).toBeCloseTo(Math.sin(Math.PI), 9);
    expect(takeCameraSnap(cur)).toBeNull(); // consumed
  });

  it('a teleport without a yaw snaps the position only', () => {
    requestCameraSnap({ x: 1, z: 2, heading: 1 });
    expect(takeCameraSnap(0.3)).toEqual({ yaw: null });
  });

  it('a pending snap waits (e.g. while flying) and is not lost', () => {
    requestCameraSnap({ x: 0, z: 0, heading: 0, cameraYaw: 1 });
    // The follow camera does not call takeCameraSnap while the drone owns the view; later it does.
    expect(teleport.cameraSnap).toBe(true);
    expect(takeCameraSnap(1)!.yaw).toBeCloseTo(1, 9);
  });
});
