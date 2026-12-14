import { describe, expect, it } from 'vitest';
import { STUB_BUILDINGS, StubWorld, stubGroundHeight } from './StubWorld';
import { pointInPolygon } from './collision';

describe('StubWorld', () => {
  const world = new StubWorld();

  it('has ground at height ~0 at the origin and gentle slopes', () => {
    expect(world.groundHeight(0, 0)).toBeCloseTo(0, 6);
    for (let x = -100; x <= 100; x += 7) {
      for (let z = -100; z <= 100; z += 7) {
        const h = stubGroundHeight(x, z);
        expect(Math.abs(h)).toBeLessThan(5);
        // Slope stays walkable: < 25% grade over 1 m.
        expect(Math.abs(stubGroundHeight(x + 1, z) - h)).toBeLessThan(0.25);
        expect(Math.abs(stubGroundHeight(x, z + 1) - h)).toBeLessThan(0.25);
      }
    }
  });

  it('keeps the spawn point (0, 0) clear of buildings', () => {
    for (const b of STUB_BUILDINGS)
      expect(pointInPolygon({ x: 0, z: 0 }, b.obstacle.points)).toBe(false);
  });

  it('blocks walking into Block A and lets you slide along it', () => {
    // Block A spans x 10..28, z -12..6. Walk east along z = 0 into its west face.
    let pos = { x: 5, z: 0 };
    for (let i = 0; i < 120; i++)
      pos = world.resolveCollision(pos, { x: pos.x + 4 / 60, z: pos.z }, 0.4);
    expect(pos.x).toBeCloseTo(10 - 0.4, 4);
    // Now move diagonally: x blocked, z advances.
    const slid = world.resolveCollision(pos, { x: pos.x + 0.1, z: pos.z + 0.1 }, 0.4);
    expect(slid.x).toBeCloseTo(pos.x, 6);
    expect(slid.z).toBeCloseTo(pos.z + 0.1, 6);
  });

  it('reports camera obstruction distance behind a wall', () => {
    // Camera 10 m east of the player with Block A (x 10..28) between them... start at x=0, end at x=30.
    const hit = world.cameraObstruction({ x: 0, y: 2, z: 0 }, { x: 30, y: 2, z: 0 });
    expect(hit).toBeCloseTo(10, 6);
  });

  it('does not obstruct when the segment passes over the roof or beside the building', () => {
    expect(world.cameraObstruction({ x: 0, y: 30, z: 0 }, { x: 30, y: 30, z: 0 })).toBeNull();
    expect(world.cameraObstruction({ x: 0, y: 2, z: 20 }, { x: 30, y: 2, z: 20 })).toBeNull();
  });

  it('detects a segment that dips below the roofline', () => {
    // From above the roof (y=30) at x=0 down to y=0 at x=30: crosses y=14 at x = 0 + 30*(16/30) = 16.
    const hit = world.cameraObstruction({ x: 0, y: 30, z: 0 }, { x: 30, y: 0, z: 0 });
    const length = Math.hypot(30, 30);
    expect(hit).toBeCloseTo((16 / 30) * length, 5);
  });
});
