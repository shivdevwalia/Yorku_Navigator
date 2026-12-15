/**
 * Buildings with `parts` (towers, rotundas, overhangs) are the main outline plus the parts: their
 * wings must block walking, courtyards and overhangs must not.
 */
import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../public/data/buildings.json?raw';
import { pointInPolygon } from './collision';
import { RealWorld } from './RealWorld';
import type { SolidBuilding } from './RealWorld';
import { Terrain } from './terrain';
import { buildingVolumes, parseWorldBuildings } from './worldData';
import type { WorldBuilding } from './worldData';

const flatTerrain = new Terrain(
  { x0: -400, z0: -100, spacing: 10, width: 81, height: 61 },
  new Float32Array(81 * 61),
);

function solids(buildings: readonly WorldBuilding[]): SolidBuilding[] {
  // Same mapping as worldStore.
  return buildings.flatMap((b) =>
    buildingVolumes(b).map((p) => ({
      id: b.id,
      outline: p.outline,
      holes: p.holes,
      top: b.base + p.height,
      bottom: p.minHeight > 0 ? b.base + p.minHeight : undefined,
    })),
  );
}

const real = parseWorldBuildings(JSON.parse(buildingsRaw) as unknown, flatTerrain).buildings;
const byId = (id: string) => real.find((b) => b.id === id)!;
const walk = (w: RealWorld, from: { x: number; z: number }, to: { x: number; z: number }) =>
  w.resolveCollision(from, to, 0.4);

describe('buildingVolumes on the real data', () => {
  it('has the main outline first, then every part', () => {
    for (const id of ['r11524916', 'w839466831', 'w29003554']) {
      const b = byId(id);
      const v = buildingVolumes(b);
      expect(b.parts.length).toBeGreaterThan(0);
      expect(v).toHaveLength(1 + b.parts.length);
      expect(v[0]).toMatchObject({ main: true, outline: b.outline, height: b.height });
    }
  });
});

describe('collision for buildings with parts', () => {
  const world = new RealWorld(flatTerrain, solids(real));

  it('blocks walking into the wings of Vari Hall and Ross, not only their towers', () => {
    // Points inside each main outline but outside every part and every hole.
    expect(world.buildingAt(-137, 65)).toBe('r11524916');
    expect(world.buildingAt(-179, 44)).toBe('w839466831');
    // Walking west into Vari Hall's east wing (z = 75 is south of its rotunda) stops at the wall.
    expect(world.buildingAt(-85, 75)).toBeNull();
    const vh = walk(world, { x: -85, z: 75 }, { x: -120, z: 75 });
    expect(vh.x).toBeGreaterThan(-102);
    expect(world.buildingAt(vh.x, vh.z)).toBeNull();
    // (-179, 44) is in Ross's wing, not in its tower part, and still solid.
    for (const p of byId('w839466831').parts) {
      expect(pointInPolygon({ x: -179, z: 44 }, p.outline)).toBe(false);
    }
  });

  it('keeps the courtyard hole of Vari Hall open', () => {
    expect(world.buildingAt(-108, 128)).toBeNull();
    const out = walk(world, { x: -108, z: 126 }, { x: -108, z: 130 });
    expect(out.z).toBeCloseTo(130, 5);
    // The courtyard walls still stop you.
    const wall = walk(world, { x: -108, z: 126 }, { x: -85, z: 126 });
    expect(wall.x).toBeLessThan(-95);
  });

  it('lets you walk under an overhang but a camera ray above the ground still hits it', () => {
    const part = byId('w29003554').parts.find((p) => p.minHeight > 0)!;
    const cx = part.outline.reduce((a, p) => a + p.x, 0) / part.outline.length;
    const cz = part.outline.reduce((a, p) => a + p.z, 0) / part.outline.length;
    // The overhang sits under the building's own tall outline, so test it standalone.
    const w = new RealWorld(flatTerrain, [
      { id: 'o', outline: part.outline, top: part.height, bottom: part.minHeight },
    ]);
    expect(w.buildingAt(cx, cz)).toBeNull();
    const out = w.resolveCollision({ x: cx - 30, z: cz }, { x: cx, z: cz }, 0.4);
    expect(out).toEqual({ x: cx, z: cz });
    expect(
      w.cameraObstruction(
        { x: cx, y: part.minHeight + 1, z: cz - 40 },
        { x: cx, y: part.minHeight + 1, z: cz + 40 },
      ),
    ).not.toBeNull();
    // Below the underside the camera passes.
    expect(
      w.cameraObstruction({ x: cx, y: 1, z: cz - 40 }, { x: cx, y: 1, z: cz + 40 }),
    ).toBeNull();
  });
});
