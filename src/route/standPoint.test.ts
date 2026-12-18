import { describe, expect, it } from 'vitest';
import {
  arrivalStandPoint,
  hasRoomAhead,
  pointAlong,
  routeHeading,
  startStandPoint,
} from './standPoint';
import type { FreeFn, Pt } from './standPoint';

/** A building filling x in [0, 10], z in [-10, 0]; everything else is free. */
const free: FreeFn = (x, z) => !(x >= -0.5 && x <= 10.5 && z >= -10.5 && z <= 0.5);

describe('stand points', () => {
  // Leaves the door at (5, 0) on the south wall, goes 3 m south, then 20 m east.
  const route: Pt[] = [
    [5, 0],
    [5, 3],
    [25, 3],
  ];

  it('measures along the polyline', () => {
    expect(pointAlong(route, 0)).toEqual([5, 0]);
    expect(pointAlong(route, 4)).toEqual([6, 3]);
    expect(pointAlong(route, 999)).toEqual([25, 3]);
  });

  it('faces the general direction ahead, not a short first kink', () => {
    // 6 m ahead of the start is (8, 3): mostly east (heading π/2 = east, 0 = south).
    const h = routeHeading(route, 0);
    expect(h).toBeGreaterThan(0.6);
    expect(h).toBeLessThan(Math.PI / 2);
    expect(routeHeading(route, 10)).toBeCloseTo(Math.PI / 2, 6);
  });

  it('starts a walk outside the wall, facing along the route with room ahead (NAV-02)', () => {
    const p = startStandPoint(route, free);
    expect(free(p.x, p.z)).toBe(true);
    expect(hasRoomAhead(p, free)).toBe(true);
    expect(Math.hypot(p.x - 5, p.z)).toBeGreaterThanOrEqual(1);
  });

  it('teleports in front of the door, outside the building, facing it (WALK-01)', () => {
    const back: Pt[] = [...route].reverse();
    const p = arrivalStandPoint(back, free);
    expect(free(p.x, p.z)).toBe(true);
    // Facing the door at (5, 0): north-ish (heading ±π).
    expect(Math.abs(Math.abs(p.heading) - Math.PI)).toBeLessThan(0.8);
  });

  it('walks back from the end when the last metres are inside a wall', () => {
    // The route ends 4 m inside the building: the stand point must still be outside.
    const into: Pt[] = [
      [5, 20],
      [5, 6],
      [5, -4],
    ];
    const p = arrivalStandPoint(into, free);
    expect(free(p.x, p.z)).toBe(true);
    expect(p.z).toBeGreaterThan(0.5);
  });

  it('falls back to the route start when nothing is free', () => {
    const p = startStandPoint(route, () => false);
    expect([p.x, p.z]).toEqual([5, 0]);
  });
});
