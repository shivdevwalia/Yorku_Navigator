import { describe, expect, it } from 'vitest';
import {
  CAMERA_DEFAULT_DISTANCE,
  CAMERA_DEFAULT_PITCH,
  CAMERA_OBSTRUCTION_MARGIN,
  limitDistance,
  orbitOffset,
} from './cameraMath';

describe('orbitOffset', () => {
  it('default camera is 6–8 m back and 4–5 m up, south of the player (looking north)', () => {
    const o = orbitOffset(0, CAMERA_DEFAULT_PITCH, CAMERA_DEFAULT_DISTANCE);
    expect(o.x).toBeCloseTo(0, 9);
    expect(o.z).toBeGreaterThan(6);
    expect(o.z).toBeLessThan(8);
    expect(o.y).toBeGreaterThan(4);
    expect(o.y).toBeLessThan(5);
  });

  it('keeps its length for any angles', () => {
    const o = orbitOffset(2.3, 0.9, 10);
    expect(Math.hypot(o.x, o.y, o.z)).toBeCloseTo(10, 9);
  });
});

describe('limitDistance', () => {
  it('leaves the distance alone when nothing is hit', () => {
    expect(limitDistance(8, null)).toBe(8);
  });

  it('pulls in to just before the obstruction', () => {
    expect(limitDistance(8, 5)).toBeCloseTo(5 - CAMERA_OBSTRUCTION_MARGIN, 9);
  });

  it('never goes below a minimum and never exceeds the desired distance', () => {
    expect(limitDistance(8, 0)).toBeGreaterThan(1);
    expect(limitDistance(8, 20)).toBe(8);
  });
});
