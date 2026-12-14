import { describe, expect, it } from 'vitest';
import {
  createBuildingIndex,
  distanceToRing,
  findBuildingAt,
  pointInPolygon,
} from './buildingIndex';
import type { IndexedBuilding } from './buildingIndex';

const sq = (x: number, z: number, s: number) => [
  { x, z },
  { x: x + s, z },
  { x: x + s, z: z + s },
  { x, z: z + s },
];

const mk = (
  id: string,
  outline: IndexedBuilding['outline'],
  holes: IndexedBuilding['holes'] = [],
): IndexedBuilding => ({
  id,
  name: id.toUpperCase(),
  named: true,
  outline,
  holes,
});

describe('pointInPolygon', () => {
  const tri = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 0, z: 10 },
  ];
  it('detects inside and outside', () => {
    expect(pointInPolygon(2, 2, tri)).toBe(true);
    expect(pointInPolygon(8, 8, tri)).toBe(false);
    expect(pointInPolygon(-1, 2, tri)).toBe(false);
  });
  it('handles concave rings', () => {
    const u = [
      { x: 0, z: 0 },
      { x: 9, z: 0 },
      { x: 9, z: 9 },
      { x: 6, z: 9 },
      { x: 6, z: 3 },
      { x: 3, z: 3 },
      { x: 3, z: 9 },
      { x: 0, z: 9 },
    ];
    expect(pointInPolygon(1, 5, u)).toBe(true);
    expect(pointInPolygon(4.5, 6, u)).toBe(false); // inside the notch
  });
});

describe('distanceToRing', () => {
  it('measures to the nearest edge', () => {
    expect(distanceToRing(15, 5, sq(0, 0, 10))).toBeCloseTo(5);
    expect(distanceToRing(13, 14, sq(0, 0, 10))).toBeCloseTo(5);
  });
});

describe('findBuildingAt', () => {
  const a = mk('a', sq(0, 0, 20));
  const courtyard = mk('c', sq(100, 100, 40), [sq(110, 110, 20)]);
  const podium = mk('p', sq(200, 200, 60));
  const tower = mk('t', sq(220, 220, 10));
  const index = createBuildingIndex([a, courtyard, podium, tower]);

  it('finds the building containing the point', () => {
    expect(findBuildingAt(index, 10, 10)?.id).toBe('a');
  });
  it('returns null on open ground', () => {
    expect(findBuildingAt(index, 60, 60)).toBeNull();
  });
  it('treats courtyards as outside', () => {
    expect(findBuildingAt(index, 120, 120)).toBeNull();
    expect(findBuildingAt(index, 105, 105)?.id).toBe('c');
  });
  it('prefers the smallest containing outline', () => {
    expect(findBuildingAt(index, 225, 225)?.id).toBe('t');
    expect(findBuildingAt(index, 205, 205)?.id).toBe('p');
  });
  it('uses the tolerance only when nothing contains the point', () => {
    expect(findBuildingAt(index, 22, 10)).toBeNull();
    expect(findBuildingAt(index, 22, 10, 3)?.id).toBe('a');
    expect(findBuildingAt(index, 30, 10, 3)).toBeNull();
  });
  it('works across grid cell borders and negative coordinates', () => {
    const neg = createBuildingIndex([mk('n', sq(-70, -70, 20))], 64);
    expect(findBuildingAt(neg, -60, -60)?.id).toBe('n');
    expect(findBuildingAt(neg, -48, -60, 3)?.id).toBe('n');
  });
});
