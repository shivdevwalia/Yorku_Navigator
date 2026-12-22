import { describe, expect, it } from 'vitest';
import {
  JUMP_SPEED,
  GRAVITY,
  RUN_SPEED,
  WALK_SPEED,
  dampAngle,
  stepVelocity,
  stepVertical,
  targetVelocity,
  wrapAngle,
} from './movement';

describe('wrapAngle / dampAngle', () => {
  it('wraps into (-π, π]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 9);
    expect(wrapAngle(-3 * Math.PI)).toBeCloseTo(Math.PI, 9);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5, 9);
  });

  it('turns the short way round', () => {
    const next = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 10, 0.05);
    // Should increase past π (wrapping), not swing back through 0.
    expect(next).toBeGreaterThan(Math.PI - 0.1);
  });
});

describe('targetVelocity', () => {
  it('is generous: at least 1.6× the old 2.6 / 5 m/s', () => {
    expect(WALK_SPEED).toBeGreaterThanOrEqual(2.6 * 1.6);
    expect(RUN_SPEED).toBeGreaterThanOrEqual(5 * 1.6);
  });

  it('jogs at WALK_SPEED and runs at RUN_SPEED', () => {
    const w = targetVelocity({ moveX: 0, moveY: 1, run: false }, 0);
    expect(Math.hypot(w.x, w.z)).toBeCloseTo(WALK_SPEED, 9);
    const r = targetVelocity({ moveX: 0, moveY: 1, run: true }, 0);
    expect(Math.hypot(r.x, r.z)).toBeCloseTo(RUN_SPEED, 9);
  });

  it('forward goes away from the camera: yaw 0 puts the camera south, so forward is north (−z)', () => {
    const v = targetVelocity({ moveX: 0, moveY: 1, run: false }, 0);
    expect(v.x).toBeCloseTo(0, 9);
    expect(v.z).toBeLessThan(0);
  });

  it('right is east when facing north', () => {
    const v = targetVelocity({ moveX: 1, moveY: 0, run: false }, 0);
    expect(v.x).toBeGreaterThan(0);
    expect(v.z).toBeCloseTo(0, 9);
  });

  it('does not go faster diagonally', () => {
    const v = targetVelocity({ moveX: 1, moveY: 1, run: true }, 0.7);
    expect(Math.hypot(v.x, v.z)).toBeCloseTo(RUN_SPEED, 9);
  });

  it('scales with analog magnitude and with the speed multiplier', () => {
    const half = targetVelocity({ moveX: 0, moveY: 0.5, run: false }, 0);
    expect(Math.hypot(half.x, half.z)).toBeCloseTo(WALK_SPEED / 2, 9);
    const fast = targetVelocity({ moveX: 0, moveY: 1, run: true }, 0, 2);
    expect(Math.hypot(fast.x, fast.z)).toBeCloseTo(RUN_SPEED * 2, 9);
  });

  it('is zero with no input', () => {
    expect(targetVelocity({ moveX: 0, moveY: 0, run: true }, 1)).toEqual({ x: 0, z: 0 });
  });
});

describe('stepVelocity', () => {
  it('accelerates smoothly (not instantly) and reaches the target without overshoot', () => {
    let v = { x: 0, z: 0 };
    const target = { x: 0, z: -RUN_SPEED };
    v = stepVelocity(v, target, 1 / 60, true);
    expect(Math.hypot(v.x, v.z)).toBeGreaterThan(0);
    expect(Math.hypot(v.x, v.z)).toBeLessThan(RUN_SPEED);
    for (let i = 0; i < 120; i++) {
      v = stepVelocity(v, target, 1 / 60, true);
      expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(RUN_SPEED + 1e-9);
    }
    expect(v.z).toBeCloseTo(-RUN_SPEED, 9);
  });

  it('decelerates to a stop', () => {
    let v = { x: RUN_SPEED, z: 0 };
    for (let i = 0; i < 60; i++) v = stepVelocity(v, { x: 0, z: 0 }, 1 / 60, true);
    expect(v).toEqual({ x: 0, z: 0 });
  });

  it('has less control in the air', () => {
    const g = stepVelocity({ x: 0, z: 0 }, { x: 4, z: 0 }, 0.1, true);
    const a = stepVelocity({ x: 0, z: 0 }, { x: 4, z: 0 }, 0.1, false);
    expect(a.x).toBeLessThan(g.x);
  });
});

describe('stepVertical', () => {
  it('follows the terrain while grounded', () => {
    const s = stepVertical({ y: 0, vy: 0, grounded: true }, 0.2, false, 1 / 60);
    expect(s).toEqual({ y: 0.2, vy: 0, grounded: true });
  });

  it('jumps, peaks near v²/2g and lands back on the ground', () => {
    let s = { y: 0, vy: 0, grounded: true };
    let peak = 0;
    s = stepVertical(s, 0, true, 1 / 60);
    expect(s.grounded).toBe(false);
    for (let i = 0; i < 300 && !s.grounded; i++) {
      peak = Math.max(peak, s.y);
      s = stepVertical(s, 0, false, 1 / 60);
    }
    expect(s.grounded).toBe(true);
    expect(s.y).toBe(0);
    expect(peak).toBeGreaterThan(0.8 * (JUMP_SPEED ** 2 / (2 * GRAVITY)));
    expect(peak).toBeLessThanOrEqual(JUMP_SPEED ** 2 / (2 * GRAVITY) + 0.05);
  });

  it('falls when the ground drops away suddenly', () => {
    const s = stepVertical({ y: 5, vy: 0, grounded: true }, 0, false, 1 / 60);
    expect(s.grounded).toBe(false);
    expect(s.y).toBeLessThan(5);
  });
});
