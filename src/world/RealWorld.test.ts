import { describe, expect, it } from 'vitest';
import { RealWorld } from './RealWorld';
import { Terrain } from './terrain';
import { SpatialGrid } from './spatialGrid';

/** 5x5 grid, 10 m spacing, covering x,z in [0, 40]. Height rises 1 m per column (x / 10). */
function slopedTerrain(): Terrain {
  const heights = new Float32Array(25);
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) heights[r * 5 + c] = c;
  return new Terrain({ x0: 0, z0: 0, spacing: 10, width: 5, height: 5 }, heights);
}

const square = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

describe('Terrain', () => {
  it('interpolates bilinearly and clamps outside the grid', () => {
    const t = slopedTerrain();
    expect(t.heightAt(0, 0)).toBeCloseTo(0);
    expect(t.heightAt(15, 7)).toBeCloseTo(1.5);
    expect(t.heightAt(40, 40)).toBeCloseTo(4);
    expect(t.heightAt(-50, 20)).toBeCloseTo(0);
    expect(t.heightAt(500, 20)).toBeCloseTo(4);
  });

  it('meshHeightAt matches the two-triangle split of each cell', () => {
    const h = new Float32Array([0, 0, 0, 10]); // 2x2 grid: only the SE corner is raised
    const t = new Terrain({ x0: 0, z0: 0, spacing: 10, width: 2, height: 2 }, h);
    expect(t.meshHeightAt(5, 5)).toBeCloseTo(0); // on the NE–SW diagonal: shared by both triangles
    expect(t.meshHeightAt(8, 8)).toBeCloseTo(6); // SE triangle slopes up towards the corner
    expect(t.meshHeightAt(2, 2)).toBeCloseTo(0);
  });
});

describe('SpatialGrid', () => {
  it('returns each nearby item once and skips far ones', () => {
    const g = new SpatialGrid(3, 10);
    g.insert(0, 0, 0, 25, 5); // spans three cells
    g.insert(1, 100, 100, 105, 105);
    g.insert(2, 12, 2, 13, 3);
    const hits = g.query(0, 0, 30, 10);
    expect(hits.sort()).toEqual([0, 2]);
    expect(g.query(90, 90, 110, 110)).toEqual([1]);
  });
});

describe('RealWorld', () => {
  const world = new RealWorld(slopedTerrain(), [
    { id: 'a', outline: square(10, 10, 20, 20), top: 12 },
    { id: 'shed', outline: square(30, 30, 33, 33), top: 2 }, // too low to be solid
    { id: 'far', outline: square(1000, 1000, 1010, 1010), top: 20 },
  ]);

  it('reports ground height from the terrain', () => {
    expect(world.groundHeight(25, 5)).toBeCloseTo(2.5);
  });

  it('lets the player move freely when nothing is nearby', () => {
    const out = world.resolveCollision({ x: 2, z: 2 }, { x: 4, z: 3 }, 0.4);
    expect(out.x).toBeCloseTo(4);
    expect(out.z).toBeCloseTo(3);
  });

  it('stops the player at a building wall and slides along it', () => {
    const out = world.resolveCollision({ x: 5, z: 15 }, { x: 11, z: 16 }, 0.4);
    expect(out.x).toBeLessThanOrEqual(10 - 0.4 + 1e-6); // pushed back out through the west wall
    expect(out.z).toBeGreaterThan(15); // keeps sliding along the wall
  });

  it('never ends up inside a building, however fast the move', () => {
    for (let i = 0; i < 20; i++) {
      const out = world.resolveCollision(
        { x: 5, z: 12 + i * 0.3 },
        { x: 25, z: 12 + i * 0.3 },
        0.4,
      );
      expect(world.buildingAt(out.x, out.z)).toBeNull();
    }
  });

  it('ignores low structures', () => {
    const out = world.resolveCollision({ x: 28, z: 31.5 }, { x: 32, z: 31.5 }, 0.4);
    expect(out.x).toBeCloseTo(32);
    expect(out.z).toBeCloseTo(31.5);
    expect(world.buildingAt(31, 31)).toBeNull();
  });

  it('finds the building under a point', () => {
    expect(world.buildingAt(15, 15)).toBe('a');
    expect(world.buildingAt(5, 5)).toBeNull();
  });

  it('camera: clear when above the roof, blocked when it passes through the building', () => {
    expect(world.cameraObstruction({ x: 5, y: 20, z: 15 }, { x: 25, y: 20, z: 15 })).toBeNull();
    const d = world.cameraObstruction({ x: 5, y: 3, z: 15 }, { x: 25, y: 3, z: 15 });
    expect(d).not.toBeNull();
    expect(d!).toBeCloseTo(5, 3); // reaches the west wall at x = 10
  });

  it('camera: a descending segment is blocked where it dips below the roof', () => {
    // From y=24 at x=5 to y=0 at x=25: height at x=10 is 18, at x=20 is 6, so it hits the roof (12) at x=15.
    const d = world.cameraObstruction({ x: 5, y: 24, z: 15 }, { x: 25, y: 0, z: 15 });
    expect(d).not.toBeNull();
    const horizontal = d! / Math.hypot(20, 24); // fraction along the segment
    expect(5 + horizontal * 20).toBeCloseTo(15, 1);
  });

  it('camera: segments away from every building are clear', () => {
    expect(world.cameraObstruction({ x: 0, y: 1, z: 0 }, { x: 5, y: 5, z: 3 })).toBeNull();
  });
});
