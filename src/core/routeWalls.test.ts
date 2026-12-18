/**
 * Routing rules added for the walkability fix (NAV-01, NAV-06): curved edges are followed, doors
 * that cannot be reached are skipped, straight legs avoid walls, and the first instruction names
 * the general direction.
 */
import { describe, expect, it } from 'vitest';
import { loadNavGraph } from './navgraph';
import { DOOR_SNAP_DISTANCE, buildSteps, planRoute, routableEntrances } from './route';
import type { PathPoint } from './astar';

describe('curved edges (pts)', () => {
  // One edge from (0, 0) to (20, 0) that bends 10 m south on the way.
  const g = loadNavGraph({
    nodes: [
      { id: 0, x: 0, z: 0 },
      { id: 1, x: 20, z: 0 },
    ],
    edges: [{ a: 0, b: 1, length: 30, kind: 'footway', stepFree: true, pts: [0, 10, 20, 10] }],
  }).data;

  it('splits a curved edge at its curve points, keeping the length', () => {
    expect(g.nodeCount).toBe(4);
    expect(g.edgeCount).toBe(3);
    let total = 0;
    for (let e = 0; e < g.edgeCount; e++) total += g.edgeLength[e]!;
    expect(total).toBeCloseTo(40, 6); // the real curve is 40 m (longer than the stated 30)
    expect(g.indexOf('0')).toBe(0); // the data's own nodes keep their indices
  });

  it('routes along the curve, not the chord', () => {
    const r = planRoute(
      g,
      { x: 0, z: 0 },
      { name: 'B', centroid: { x: 20, z: 0 }, entrances: [{ x: 20, z: 0 }] },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.polyline.some((p) => p[1] > 9)).toBe(true);
    expect(r.length).toBeCloseTo(40, 3);
  });
});

describe('doors', () => {
  it('only routes to doors joined to the network when the data says which those are', () => {
    const doors = [
      { x: 0, z: 0, node: 3 },
      { x: 5, z: 5 },
    ];
    expect(routableEntrances(doors)).toEqual([{ x: 0, z: 0, node: 3 }]);
    const lone: { x: number; z: number; node?: number }[] = [{ x: 5, z: 5 }];
    expect(routableEntrances(lone)).toEqual(lone);
  });

  // Main path along z = 0 from x 0 to 100; a door at (50, 20), 20 m from it.
  const g = loadNavGraph({
    nodes: [
      { id: 0, x: 0, z: 0 },
      { id: 1, x: 100, z: 0 },
    ],
    edges: [{ a: 0, b: 1, length: 100, kind: 'footway', stepFree: true }],
  }).data;
  const dest = {
    name: 'Far door',
    centroid: { x: 50, z: 30 },
    entrances: [{ x: 50, z: 20, node: 7 }],
  };

  it('does not join a door to a far path by a straight leg it cannot vouch for', () => {
    expect(20).toBeGreaterThan(DOOR_SNAP_DISTANCE);
    expect(planRoute(g, { x: 0, z: 0 }, dest).ok).toBe(false);
  });

  it('does, when clearLeg says the straight leg is clear', () => {
    const r = planRoute(g, { x: 0, z: 0 }, dest, { clearLeg: () => true });
    expect(r.ok).toBe(true);
  });

  it('joins the start to the nearest path it can walk to, skipping one behind a wall', () => {
    // Two parallel paths: z = 2 (behind a wall along z = 1) and z = -5.
    const two = loadNavGraph({
      nodes: [
        { id: 0, x: 0, z: 2 },
        { id: 1, x: 100, z: 2 },
        { id: 2, x: 0, z: -5 },
        { id: 3, x: 100, z: -5 },
      ],
      edges: [
        { a: 0, b: 1, length: 100, kind: 'footway', stepFree: true },
        { a: 2, b: 3, length: 100, kind: 'footway', stepFree: true },
        { a: 1, b: 3, length: 7, kind: 'footway', stepFree: true },
      ],
    }).data;
    const wallAtZ1 = (_ax: number, az: number, _bx: number, bz: number) =>
      !(Math.min(az, bz) < 1 && Math.max(az, bz) > 1);
    const r = planRoute(
      two,
      { x: 50, z: 0 },
      { name: 'E', centroid: { x: 100, z: -5 }, entrances: [{ x: 100, z: -5 }] },
      { clearLeg: wallAtZ1 },
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.polyline[1]![1]).toBeCloseTo(-5, 6);
  });
});

describe('departure direction (NAV-06)', () => {
  it('names the direction of the first stretch, not of a short first leg', () => {
    // 3 m west, then 19 m north-north-west: "Head north", not "Head west".
    const pts: PathPoint[] = [
      [0, 0],
      [-3, 0],
      [-6, -19],
    ];
    const steps = buildSteps(pts, ['access', 'footway'], 'Lassonde');
    expect(steps[0]!.text).toBe('Head north');
  });
});
