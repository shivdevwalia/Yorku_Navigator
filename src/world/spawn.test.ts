import { describe, expect, it } from 'vitest';
import { RealWorld } from './RealWorld';
import { cameraHasRoom, cameraRoom, findSpawn, outwardNormal } from './spawn';
import { Terrain } from './terrain';
import type { NavPath, WorldBuilding } from './worldData';

const terrain = new Terrain(
  { x0: -100, z0: -100, spacing: 10, width: 21, height: 21 },
  new Float32Array(441),
);
const outline = [
  { x: 0, z: 0 },
  { x: 20, z: 0 },
  { x: 20, z: 10 },
  { x: 0, z: 10 },
];
const vh: WorldBuilding = {
  id: 'r1',
  name: 'Vari Hall',
  named: true,
  code: 'VH',
  buildingType: 'university',
  outline,
  holes: [],
  height: 12,
  base: 0,
  top: 12,
  centroid: { x: 10, z: 5 },
  area: 200,
  entrances: [{ x: 10, z: 10, type: 'main' }],
  parts: [],
};
const sq = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];
const world = new RealWorld(terrain, [{ id: vh.id, outline: vh.outline, top: vh.top }]);

describe('findSpawn', () => {
  const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
    Math.hypot(a.x - b.x, a.z - b.z);

  it('computes the outward normal of the nearest outline edge', () => {
    expect(outwardNormal(outline, { x: 10, z: 10 })).toEqual({ x: 0, z: 1 }); // south wall
    const west = outwardNormal(outline, { x: 0, z: 5 })!; // west wall
    expect(west.x).toBeCloseTo(-1, 9);
    expect(west.z).toBeCloseTo(0, 9);
    // Independent of the winding.
    const rev = outwardNormal([...outline].reverse(), { x: 10, z: 10 })!;
    expect(rev.x).toBeCloseTo(0, 9);
    expect(rev.z).toBeCloseTo(1, 9);
  });

  it('starts 6–10 m out from the entrance on the nearest walkway, never against the wall', () => {
    const paths: NavPath[] = [
      { kind: 'footway', layer: 0, pts: [-30, 14, 50, 14] }, // 4 m from the wall: too close
      { kind: 'footway', layer: 0, pts: [-30, 19, 50, 19] }, // 9 m out
      { kind: 'road', layer: 0, pts: [-30, 18, 50, 18] }, // roads are not valid starts
    ];
    const s = findSpawn([vh], [{ x: 10, z: 12 }], world, 'VH', undefined, paths);
    const d = dist(s, { x: 10, z: 10 });
    expect(d).toBeGreaterThanOrEqual(6);
    expect(d).toBeLessThanOrEqual(10);
    expect(s.z).toBeCloseTo(19, 5);
    expect(Math.abs(s.x - 10)).toBeLessThan(3); // straight out from the entrance
    // Faces the entrance: north (−z), heading π.
    expect(Math.abs(Math.abs(s.heading) - Math.PI)).toBeLessThan(0.3);
  });

  it('uses the point straight out from the entrance when there is no walkway nearby', () => {
    const s = findSpawn([vh], [], world, 'VH', undefined, []);
    expect(s.x).toBeCloseTo(10, 5);
    expect(s.z).toBeCloseTo(18, 5);
    expect(Math.abs(Math.abs(s.heading) - Math.PI)).toBeLessThan(1e-9);
  });

  it('falls back to a clear navgraph node and then to the fallback point', () => {
    const nodes = [
      { x: 10, z: 5 }, // inside the building
      { x: 10, z: 12 }, // too close to the entrance
      { x: 40, z: 40 },
    ];
    const blocked = new RealWorld(terrain, [
      { id: vh.id, outline: vh.outline, top: vh.top },
      { id: 'b', outline: sq(2, 13, 18, 30), top: 20 }, // blocks the space in front of the entrance
    ]);
    expect(findSpawn([vh], nodes, blocked, 'VH')).toMatchObject({ x: 40, z: 40 });
  });

  it('prefers a start where the follow camera has room behind the player (MODE-16)', () => {
    // A start place without an outline (a `?from=` place): the nearest clear node stands with its
    // back 1 m from a wall, so the camera could only sit overhead; the next one has open space.
    const place: WorldBuilding = { ...vh, code: '__from', outline: [], centroid: { x: 10, z: 30 } };
    place.entrances = [{ x: 10, z: 30, type: 'yes' }];
    const walled = new RealWorld(terrain, [
      { id: vh.id, outline: vh.outline, top: vh.top },
      { id: 'wall', outline: sq(0, 42, 20, 50), top: 15 }, // south of the first node
    ]);
    const cramped = { x: 10, z: 41 };
    const open = { x: 10, z: 22 };
    // Facing the place (north from the first, south from the second).
    expect(cameraRoom(walled, cramped, Math.PI)).toBeLessThan(2);
    expect(cameraHasRoom(walled, cramped, Math.PI)).toBe(false);
    expect(cameraRoom(walled, open, 0)).toBeCloseTo(8, 5);
    const s = findSpawn([place], [cramped, open], walled, '__from');
    expect(s).toMatchObject(open);
    // With no roomy node at all it still uses the nearest clear one.
    expect(findSpawn([place], [cramped], walled, '__from')).toMatchObject(cramped);
  });

  it('falls back when the building code is unknown', () => {
    expect(findSpawn([vh], [], world, 'ZZ')).toMatchObject({ x: 0, z: 0 });
  });
});
