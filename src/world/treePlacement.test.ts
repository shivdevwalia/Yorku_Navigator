import { describe, expect, it } from 'vitest';
import { makeObstructions, placeTrees } from './treePlacement';
import { Terrain } from './terrain';

const terrain = new Terrain(
  { x0: -200, z0: -200, spacing: 8, width: 51, height: 51 },
  new Float32Array(51 * 51).fill(3),
);
const sq = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];
const building = { outline: sq(0, 0, 10, 10) };
const road = { kind: 'footway', pts: [-50, 30, 50, 30], layer: 0 };

describe('tree placement', () => {
  it('blocks points on buildings and on paths (with margin) but not elsewhere', () => {
    const o = makeObstructions([building], [road]);
    expect(o.blocked(5, 5, 0)).toBe(true);
    expect(o.blocked(11, 5, 2)).toBe(true); // within margin of the wall
    expect(o.blocked(14, 5, 2)).toBe(false);
    expect(o.blocked(20, 30.5, 0)).toBe(true); // on the footway
    expect(o.blocked(20, 33, 0.5)).toBe(false);
  });

  it('places OSM points on the terrain, dropping those inside buildings', () => {
    const trees = placeTrees({
      points: [
        { x: 30, z: 50 },
        { x: 5, z: 5 },
      ],
      woods: [],
      buildings: [building],
      paths: [],
      terrain,
    });
    expect(trees).toHaveLength(1);
    expect(trees[0]!.y).toBeCloseTo(3);
  });

  it('scatters trees in woods without touching buildings or paths, deterministically and capped', () => {
    const wood = { id: 'w', kind: 'wood', outline: sq(-100, -100, 100, 100), holes: [] };
    const args = {
      points: [],
      woods: [wood],
      buildings: [building],
      paths: [road],
      terrain,
    };
    const a = placeTrees(args);
    const b = placeTrees(args);
    expect(a.length).toBeGreaterThan(300);
    expect(a).toEqual(b);
    const o = makeObstructions([building], [road]);
    for (const t of a) {
      expect(o.blocked(t.x, t.z, 1.4)).toBe(false);
      expect(t.x).toBeGreaterThanOrEqual(-100);
      expect(t.x).toBeLessThanOrEqual(100);
    }
    const capped = placeTrees({ ...args, maxScattered: 100 });
    expect(capped.length).toBeLessThan(160);
  });

  it('respects holes in wood polygons', () => {
    const wood = {
      id: 'w',
      kind: 'wood',
      outline: sq(-100, -100, 100, 100),
      holes: [sq(-60, -60, 60, 60)],
    };
    const trees = placeTrees({ points: [], woods: [wood], buildings: [], paths: [], terrain });
    for (const t of trees) expect(Math.abs(t.x) > 60 || Math.abs(t.z) > 60).toBe(true);
  });
});
