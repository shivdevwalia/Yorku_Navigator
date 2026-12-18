import { describe, expect, it } from 'vitest';
import {
  RIM_BUTTON_ANGLES,
  cameraRotation,
  clampViewCenter,
  dotRadius,
  fitMaxMPerPx,
  headingScreenAngle,
  needsRedraw,
  rimMarginForAngle,
  viewRotation,
  wrapAngle,
  yawToHeading,
} from './mapMath';
import type { DrawState } from './mapMath';

describe('cameraRotation (MAP-09)', () => {
  it('matches the heading-up rotation when the camera sits behind the player', () => {
    // The follow camera recentres to yaw = heading + π.
    for (const heading of [0, 0.7, Math.PI / 2, Math.PI, -2.5]) {
      const yaw = heading + Math.PI;
      expect(
        wrapAngle(cameraRotation('rotate', yaw) - viewRotation('rotate', heading)),
      ).toBeCloseTo(0);
    }
  });

  it('is 0 in north-up mode', () => {
    expect(cameraRotation('north', 1.3)).toBe(0);
  });

  it('puts the camera forward direction straight up on screen', () => {
    const yaw = 0.9;
    const rot = cameraRotation('rotate', yaw);
    expect(wrapAngle(headingScreenAngle(yawToHeading(yaw), rot))).toBeCloseTo(0);
  });
});

describe('yawToHeading', () => {
  it('a drone looking north (yaw 0) has the heading of a player facing north (π)', () => {
    expect(Math.abs(yawToHeading(0))).toBeCloseTo(Math.PI);
  });
});

describe('clampViewCenter (MAP-07)', () => {
  const b = { minX: -100, minZ: -50, maxX: 100, maxZ: 50 };
  it('keeps the centre inside the bounds', () => {
    const v = clampViewCenter({ cx: 500, cz: -400, rotation: 0, mPerPx: 1 }, b);
    expect(v.cx).toBe(100);
    expect(v.cz).toBe(-50);
  });
  it('returns the same object when nothing changes', () => {
    const v = { cx: 0, cz: 0, rotation: 0, mPerPx: 1 };
    expect(clampViewCenter(v, b)).toBe(v);
  });
});

describe('fitMaxMPerPx (MAP-07)', () => {
  it('lets the campus just fit the screen when zoomed fully out', () => {
    const b = { minX: 0, minZ: 0, maxX: 2000, maxZ: 1500 };
    const m = fitMaxMPerPx(b, 1000, 1000);
    expect(m).toBeCloseTo(2.1);
  });
  it('is capped and floored', () => {
    const big = { minX: 0, minZ: 0, maxX: 1e6, maxZ: 1e6 };
    expect(fitMaxMPerPx(big, 100, 100, 8)).toBe(8);
    const tiny = { minX: 0, minZ: 0, maxX: 1, maxZ: 1 };
    expect(fitMaxMPerPx(tiny, 1000, 1000, 8, 1)).toBe(1);
  });
});

describe('dotRadius', () => {
  it('shrinks when zoomed out and stays within limits', () => {
    expect(dotRadius(4)).toBeLessThan(dotRadius(1.2));
    expect(dotRadius(100)).toBeGreaterThanOrEqual(1.6);
    expect(dotRadius(0.01)).toBeLessThanOrEqual(4.2);
  });
});

describe('rimMarginForAngle (MAP-14)', () => {
  it('pushes the edge arrow inward under the rim buttons only', () => {
    for (const a of RIM_BUTTON_ANGLES) expect(rimMarginForAngle(a + 0.1, 14, 20, 0.4)).toBe(34);
    expect(rimMarginForAngle(Math.PI, 14, 20, 0.4)).toBe(14);
    expect(rimMarginForAngle(0, 14, 20, 0.4)).toBe(14);
  });
});

describe('needsRedraw with camera rotation', () => {
  const base: DrawState = {
    x: 0,
    z: 0,
    heading: 0,
    mPerPx: 1,
    mode: 'rotate',
    width: 100,
    height: 100,
    dpr: 1,
    route: null,
    destX: null,
    destZ: null,
    version: 1,
    rotation: 0,
  };
  it('redraws when only the camera turns', () => {
    expect(needsRedraw(base, { ...base, rotation: 0.2 })).toBe(true);
    expect(needsRedraw(base, { ...base, rotation: 0.001 })).toBe(false);
  });
  it('redraws when the extra key changes', () => {
    expect(needsRedraw(base, { ...base, extraKey: 'fly' })).toBe(true);
  });
});
