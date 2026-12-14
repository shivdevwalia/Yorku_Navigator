import { describe, expect, it } from 'vitest';
import { RealWorld } from './RealWorld';
import { findSpawn } from './spawn';
import { Terrain } from './terrain';
import type { WorldBuilding } from './worldData';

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
const world = new RealWorld(terrain, [vh]);

describe('findSpawn', () => {
  it('picks the closest walkway node that is not inside a building', () => {
    const nodes = [
      { x: 10, z: 5 }, // inside the building
      { x: 10, z: 14 },
      { x: 40, z: 40 },
    ];
    const s = findSpawn([vh], nodes, world);
    expect(s).toMatchObject({ x: 10, z: 14 });
    // Faces the entrance at (10, 10): north (−z), i.e. heading π.
    expect(Math.abs(Math.abs(s.heading) - Math.PI)).toBeLessThan(1e-9);
  });

  it('falls back when the building code is unknown', () => {
    expect(findSpawn([vh], [], world, 'ZZ')).toMatchObject({ x: 0, z: 0 });
  });
});
