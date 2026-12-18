import { describe, expect, it } from 'vitest';
import {
  arrivalStandPoint,
  hasRoomAhead,
  pointAlong,
  routeHeading,
  startStandPoint,
} from './standPoint';
import type { FreeFn, Pt } from './standPoint';
import { ARRIVAL_RADIUS, hasArrived } from './tracking';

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

  it('lands within the arrival radius when the door link runs along a wall (DB, TFC)', () => {
    // A long building at x in [-20, 30], z in [-10, 0]. The route's last 35 m run 0.1 m from its
    // south wall to the door at (5, 0): no point on the line itself is free.
    const wall: FreeFn = (x, z) => !(x >= -20.5 && x <= 30.5 && z >= -10.5 && z <= 0.5);
    const hug: Pt[] = [
      [40, 3],
      [40, 0.1],
      [5, 0.1],
      [5, 0],
    ];
    const p = arrivalStandPoint(hug, wall);
    expect(wall(p.x, p.z)).toBe(true);
    const fromDoor = Math.hypot(p.x - 5, p.z);
    expect(fromDoor).toBeLessThanOrEqual(ARRIVAL_RADIUS - 0.5);
    expect(hasArrived(p, { x: 5, z: 0 })).toBe(true);
    expect(fromDoor).toBeGreaterThan(2); // still a few metres out, not on the door
    // Facing the door (west-ish: heading -π/2).
    expect(Math.abs(p.heading + Math.PI / 2)).toBeLessThan(0.6);
  });

  it('never lands further out than the arrival radius; falls back to 3 m before the door', () => {
    const p = arrivalStandPoint(route.slice().reverse(), () => false);
    expect(Math.hypot(p.x - 5, p.z)).toBeCloseTo(3, 6);
    const q = arrivalStandPoint(route.slice().reverse(), (x, z) => Math.hypot(x - 5, z) > 7);
    expect(Math.hypot(q.x - 5, q.z)).toBeCloseTo(3, 6); // nothing free within 5.5 m: same fallback
  });

  it('falls back to the route start when nothing is free', () => {
    const p = startStandPoint(route, () => false);
    expect([p.x, p.z]).toEqual([5, 0]);
  });
});
