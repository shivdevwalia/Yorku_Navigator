import { describe, expect, it } from 'vitest';
import { SOLID_MIN_HEIGHT, SolidIndex, walkBlockingFootprints } from './walkable';
import type { SolidBuildingInput } from './walkable';
import { MIN_SOLID_HEIGHT } from '../world/RealWorld';

const sq = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

describe('walkBlockingFootprints (same rules as the 3D world)', () => {
  it('uses the same minimum solid height as RealWorld', () => {
    expect(SOLID_MIN_HEIGHT).toBe(MIN_SOLID_HEIGHT);
  });

  it('keeps tall buildings, drops low sheds, high overhangs and bus shelters', () => {
    const list: SolidBuildingInput[] = [
      { id: 'hall', outline: sq(0, 0, 10, 10), height: 12 },
      { id: 'shed', outline: sq(20, 0, 22, 2), height: 2 },
      { id: 'shelter', outline: sq(30, 0, 33, 2), height: 3, buildingType: 'shelter' },
      {
        id: 'tower',
        outline: sq(40, 0, 50, 10),
        height: 1, // podium too low to block...
        parts: [
          { outline: sq(40, 0, 45, 5), height: 30 }, // ...but the tower part does
          { outline: sq(45, 5, 50, 10), height: 12, minHeight: 4 }, // high overhang: walk under
          { outline: sq(45, 0, 50, 5), height: 12, minHeight: 1 }, // low overhang: blocks
        ],
      },
    ];
    const ids = walkBlockingFootprints(list).map((f) => f.id);
    expect(ids).toEqual(['hall', 'tower', 'tower']);
  });

  it('treats courtyards as open', () => {
    const idx = new SolidIndex(
      walkBlockingFootprints([
        { id: 'c', outline: sq(0, 0, 30, 30), holes: [sq(10, 10, 20, 20)], height: 10 },
      ]),
    );
    expect(idx.at(5, 5)?.id).toBe('c');
    expect(idx.at(15, 15)).toBeNull();
    expect(idx.depth(15, 15)).toBe(0);
    expect(idx.depth(5, 15)).toBeCloseTo(5, 6); // 5 m from both the outer wall and the courtyard
  });
});

describe('SolidIndex', () => {
  const idx = new SolidIndex(
    walkBlockingFootprints([{ id: 'b', outline: sq(0, 0, 10, 10), height: 10 }]),
  );

  it('measures how much of a segment runs inside', () => {
    expect(idx.insideLength(-5, 5, 15, 5, 0)).toBeCloseTo(10, 0);
    // Deeper than 1 m: the middle 8 m.
    expect(idx.insideLength(-5, 5, 15, 5, 1)).toBeCloseTo(8, 0);
    // Grazing along the wall 0.3 m inside does not count at 0.5 m.
    expect(idx.insideLength(-5, 0.3, 15, 0.3, 0.5)).toBe(0);
    expect(idx.maxDepth(-5, 5, 15, 5)).toBeCloseTo(5, 1);
  });

  it('gives the clearance from the nearest wall', () => {
    expect(idx.clearance(12, 5)).toBeCloseTo(2, 6);
    expect(idx.clearance(5, 5)).toBe(0);
    expect(idx.clearance(30, 30)).toBe(Infinity);
  });
});
