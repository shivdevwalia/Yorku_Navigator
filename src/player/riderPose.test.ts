import { describe, expect, it } from 'vitest';
import { RIDE, crankAngle, riderPose } from './riderPose';

describe('riderPose', () => {
  it('is the plain idle pose when not riding', () => {
    const p = riderPose(1.3, 0);
    for (const b of Object.values(p)) {
      expect(Math.abs(b.x)).toBe(0);
      expect(Math.abs(b.z)).toBe(0);
    }
  });

  it('reaches both arms forward to the bars and leans the torso in', () => {
    const p = riderPose(0, 1);
    expect(p.armLeft.x).toBeLessThan(-0.9);
    expect(p.armRight.x).toBe(p.armLeft.x);
    expect(p.armLeft.z).toBe(-p.armRight.z);
    expect(p.torso.x).toBeGreaterThan(0.1);
  });

  it('moves the legs in opposite phase, never behind hanging straight down', () => {
    for (let c = 0; c < Math.PI * 2; c += 0.1) {
      const p = riderPose(c, 1);
      expect(p.legLeft.x + p.legRight.x).toBeCloseTo(2 * RIDE.leg, 9);
      expect(p.legLeft.x).toBeLessThanOrEqual(1e-9);
      expect(p.legRight.x).toBeLessThanOrEqual(1e-9);
    }
    const a = riderPose(Math.PI / 2, 1);
    expect(a.legLeft.x - a.legRight.x).toBeCloseTo(2 * RIDE.legSwing, 9);
  });

  it('keeps the legs moving when the bike rolls backwards', () => {
    // The crank follows the signed wheel angle, so reversing pedals backwards instead of freezing.
    const fwd = [0, 0.5, 1].map((w) => riderPose(crankAngle(w), 1).legLeft.x);
    const back = [0, -0.5, -1].map((w) => riderPose(crankAngle(w), 1).legLeft.x);
    expect(new Set(fwd.map((v) => v.toFixed(4))).size).toBe(3);
    expect(new Set(back.map((v) => v.toFixed(4))).size).toBe(3);
  });

  it('blends in with the riding weight', () => {
    expect(riderPose(0, 0.5).armLeft.x).toBeCloseTo(RIDE.arm / 2, 9);
  });
});
