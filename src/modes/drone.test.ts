import { describe, expect, it } from 'vitest';
import {
  DRONE_MAX_PITCH,
  DRONE_MIN_PITCH,
  FLY_BOUNDS,
  applyLook,
  beaconOpacity,
  beaconScale,
  droneDelta,
  droneForward,
  droneInputBlocked,
  droneSpeed,
  droneSubsteps,
  launchPose,
  lookAtAngles,
  softBoundAxis,
} from './drone';

const base = { x: 0, y: 50, z: 0, yaw: 0, pitch: 0 };

describe('drone look (MODE-01)', () => {
  it('drag right (negative lookYaw, as the input writes it) turns the view right (towards +x when facing north)', () => {
    const s = applyLook(base, -0.2, 0);
    expect(droneForward(s).x).toBeGreaterThan(0);
  });

  it('drag down (positive lookPitch) looks down, drag up looks up', () => {
    expect(applyLook(base, 0, 0.3).pitch).toBeCloseTo(-0.3);
    expect(applyLook(base, 0, -0.3).pitch).toBeCloseTo(0.3);
  });

  it('clamps pitch both ways and accumulates yaw freely', () => {
    expect(applyLook(base, 0, 99).pitch).toBe(DRONE_MIN_PITCH);
    expect(applyLook(base, 0, -99).pitch).toBe(DRONE_MAX_PITCH);
    let s = base;
    for (let i = 0; i < 10; i++) s = applyLook(s, 0.5, 0);
    expect(s.yaw).toBeCloseTo(5);
  });

  it('moves along the new heading after turning', () => {
    const turned = applyLook(base, -Math.PI / 2, 0); // now facing east
    const d = droneDelta(turned, { right: 0, forward: 1, up: 0, fast: false }, 50, 1);
    expect(d.x).toBeCloseTo(droneSpeed(50), 5);
    expect(Math.abs(d.z)).toBeLessThan(1e-9);
  });
});

describe('drone launch (MODE-F1)', () => {
  it('lookAtAngles points the forward vector at the target', () => {
    const from = { x: 3, y: 20, z: -4 };
    const to = { x: -10, y: 1, z: 12 };
    const a = lookAtAngles(from, to);
    const f = droneForward({ ...from, ...a });
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    expect(f.x).toBeCloseTo((to.x - from.x) / len, 6);
    expect(f.y).toBeCloseTo((to.y - from.y) / len, 6);
    expect(f.z).toBeCloseTo((to.z - from.z) / len, 6);
  });

  it('launches behind the player on the follow camera side, above, and looking at the player', () => {
    const player = { x: 100, y: 5, z: -40 };
    const yaw = 0.7;
    const s = launchPose(player, yaw, 16, 14);
    expect(s.y).toBe(19);
    expect(Math.hypot(s.x - player.x, s.z - player.z)).toBeCloseTo(16);
    // Camera side: the orbit camera sits at player + (sin yaw, cos yaw).
    expect((s.x - player.x) * Math.sin(yaw) + (s.z - player.z) * Math.cos(yaw)).toBeGreaterThan(0);
    // The player's chest projects to the centre of the view (forward ray passes through it).
    const f = droneForward(s);
    const v = { x: player.x - s.x, y: player.y + 1 - s.y, z: player.z - s.z };
    const len = Math.hypot(v.x, v.y, v.z);
    expect(f.x * v.x + f.y * v.y + f.z * v.z).toBeCloseTo(len, 6);
    expect(s.pitch).toBeLessThan(-0.4); // looking down
  });

  it('straight-up launch keeps the follow camera heading', () => {
    const s = launchPose({ x: 0, y: 0, z: 0 }, 1.2, 0, 26);
    expect(s.yaw).toBeCloseTo(1.2 + Math.PI);
    expect(s.pitch).toBe(DRONE_MIN_PITCH);
  });
});

describe('drone frame rate', () => {
  it('sub-steps keep the total equal to the frame time down to 4 fps', () => {
    for (const fps of [144, 60, 30, 20, 10, 5, 4]) {
      const { n, h } = droneSubsteps(1 / fps);
      expect(n * h).toBeCloseTo(1 / fps, 9);
      expect(h).toBeLessThanOrEqual(1 / 30 + 1e-9);
    }
    expect(droneSubsteps(1 / 60).n).toBe(1);
    expect(droneSubsteps(0.1).n).toBe(3);
  });

  it('caps a huge frame (tab switch) and handles zero', () => {
    const { n, h } = droneSubsteps(5);
    expect(n * h).toBeCloseTo(0.25, 9);
    expect(droneSubsteps(0).n).toBe(0);
  });

  it('distance flown in one second is the same at 10 fps and 60 fps', () => {
    const fly = (fps: number) => {
      let z = 0;
      for (let f = 0; f < fps; f++) {
        const { n, h } = droneSubsteps(1 / fps);
        for (let i = 0; i < n; i++)
          z += droneDelta(base, { right: 0, forward: 1, up: 0, fast: false }, 50, h).z;
      }
      return z;
    };
    expect(fly(10)).toBeCloseTo(fly(60), 6);
    expect(-fly(60)).toBeCloseTo(droneSpeed(50), 6);
  });
});

describe('fly bounds (MODE-12)', () => {
  it('covers the campus data box plus a margin, not ±1900 m', () => {
    expect(FLY_BOUNDS.minX).toBeLessThan(-1100);
    expect(FLY_BOUNDS.maxX).toBeGreaterThan(1050);
    expect(FLY_BOUNDS.maxX).toBeLessThan(1400);
    expect(FLY_BOUNDS.minZ).toBeLessThan(-900);
    expect(FLY_BOUNDS.maxZ).toBeGreaterThan(850);
    expect(FLY_BOUNDS.maxZ).toBeLessThan(1200);
  });

  it('soft stop: full speed inside, slows in the band, never passes the edge, inward is free', () => {
    expect(softBoundAxis(0, 5, -1000, 1000, 150)).toBe(5);
    const nearEdge = softBoundAxis(950, 5, -1000, 1000, 150) - 950;
    expect(nearEdge).toBeGreaterThan(0);
    expect(nearEdge).toBeLessThan(5);
    let x = 900;
    for (let i = 0; i < 2000; i++) x = softBoundAxis(x, 10, -1000, 1000, 150);
    expect(x).toBeLessThanOrEqual(1000);
    expect(x).toBeGreaterThan(990);
    expect(softBoundAxis(1000, -5, -1000, 1000, 150)).toBe(995);
    expect(softBoundAxis(-990, -5, -1000, 1000, 150)).toBeGreaterThan(-995);
    // Already outside (e.g. launched past the edge): may come back, can't go further.
    expect(softBoundAxis(1100, 5, -1000, 1000, 150)).toBe(1100);
    expect(softBoundAxis(1100, -5, -1000, 1000, 150)).toBe(1095);
  });
});

describe('beacon and panels', () => {
  it('beacon grows with distance and fades out close up', () => {
    expect(beaconScale(5)).toBe(1);
    expect(beaconScale(300)).toBeGreaterThan(8);
    expect(beaconOpacity(5)).toBe(0);
    expect(beaconOpacity(300)).toBeCloseTo(0.9);
    expect(beaconOpacity(20)).toBeGreaterThan(0);
    expect(beaconOpacity(20)).toBeLessThan(0.9);
  });

  it('drone input is blocked while a modal panel is open (MODE-09)', () => {
    expect(droneInputBlocked(undefined)).toBe(false);
    expect(droneInputBlocked({ querySelector: () => null })).toBe(false);
    expect(
      droneInputBlocked({ querySelector: (q) => (q.includes('aria-modal') ? {} : null) }),
    ).toBe(true);
  });
});
