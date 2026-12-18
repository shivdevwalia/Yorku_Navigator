/** Open passages (archways) in the game world: collision, camera and the building mesh. */
import { describe, expect, it } from 'vitest';
import type { Passage } from '../core/passage';
import { buildingSolids } from '../core/walkable';
import { buildBuildingsGeometry, PART_GABLE, PART_WALL } from './buildingMesh';
import { RealWorld } from './RealWorld';
import { Terrain } from './terrain';
import type { WorldBuilding } from './worldData';

const flat = () =>
  new Terrain({ x0: -50, z0: -50, spacing: 50, width: 3, height: 3 }, new Float32Array(9));

const arch: Passage = {
  points: [
    { x: 10, z: 0 },
    { x: 10, z: 10 },
  ],
  width: 4,
  clear: 3,
};

function hall(passages: Passage[] = [arch]): WorldBuilding {
  const outline = [
    { x: 0, z: 0 },
    { x: 20, z: 0 },
    { x: 20, z: 10 },
    { x: 0, z: 10 },
  ];
  return {
    id: 'hall',
    name: 'hall',
    named: false,
    code: null,
    buildingType: 'university',
    outline,
    holes: [],
    height: 12,
    base: 0,
    top: 12,
    centroid: { x: 10, z: 5 },
    area: 200,
    entrances: [],
    parts: [],
    passages,
  };
}

describe('walking and the camera through a passage', () => {
  const b = hall();
  const world = new RealWorld(flat(), buildingSolids(b, b.base));

  it('the player walks through the archway but not through the wall beside it', () => {
    const through = world.resolveCollision({ x: 10, z: -3 }, { x: 10, z: 13 }, 0.35);
    expect(through.z).toBeCloseTo(13);
    const wall = world.resolveCollision({ x: 5, z: -3 }, { x: 5, z: 13 }, 0.35);
    expect(wall.z).toBeLessThan(-0.3);
    // Sideways inside the passage: stopped by its side wall (x = 8).
    const side = world.resolveCollision({ x: 10, z: 5 }, { x: 6, z: 5 }, 0.35);
    expect(side.x).toBeCloseTo(8.35, 2);
    expect(world.buildingAt(10, 5)).toBeNull();
    expect(world.buildingAt(5, 5)).toBe('hall');
  });

  it('the camera sees through the opening below the lintel and hits the lintel above', () => {
    expect(world.cameraObstruction({ x: 10, y: 1.6, z: -5 }, { x: 10, y: 1.6, z: 15 })).toBeNull();
    // Higher up the ray meets the wall over the archway at z = 0.
    expect(world.cameraObstruction({ x: 10, y: 6, z: -5 }, { x: 10, y: 6, z: 15 })).toBeCloseTo(5);
    // From inside the passage, looking up and back: the lintel underside (y = 3).
    const d = world.cameraObstruction({ x: 10, y: 1.6, z: 5 }, { x: 10, y: 4.4, z: 7.8 });
    expect(d).not.toBeNull();
    expect(d!).toBeCloseTo(Math.hypot(1.4, 1.4), 3);
  });
});

/** Wall triangles (normal horizontal) of one kind with their vertices, from the merged geometry. */
function walls(geo: ReturnType<typeof buildBuildingsGeometry>, kind = PART_WALL) {
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  const info = geo.getAttribute('aInfo');
  const idx = geo.getIndex()!;
  const out: { v: [number, number, number][]; nx: number; nz: number }[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    if (Math.abs(n.getY(a)) > 0.01 || info.getW(a) !== kind) continue;
    const v = [a, idx.getX(i + 1), idx.getX(i + 2)].map(
      (k) => [p.getX(k), p.getY(k), p.getZ(k)] as [number, number, number],
    );
    out.push({ v, nx: n.getX(a), nz: n.getZ(a) });
  }
  return out;
}

/** True when a triangle of the plane z = const covers (x, y). */
function covers(t: [number, number, number][], x: number, y: number): boolean {
  const s = (a: number[], b: number[]) =>
    (b[0]! - a[0]!) * (y - a[1]!) - (b[1]! - a[1]!) * (x - a[0]!);
  const d = [s(t[0]!, t[1]!), s(t[1]!, t[2]!), s(t[2]!, t[0]!)];
  return d.every((k) => k >= -1e-9) || d.every((k) => k <= 1e-9);
}

describe('building mesh with a passage', () => {
  const geo = buildBuildingsGeometry([hall()]);
  const all = walls(geo);
  const front = all.filter((w) => w.v.every((q) => Math.abs(q[2]) < 1e-6));
  const at = (x: number, y: number) =>
    front.some((w) =>
      covers(
        w.v.map((q) => [q[0], q[1], 0]),
        x,
        y,
      ),
    );

  it('the front wall opens below the clear height, with the lintel face above', () => {
    expect(at(10, 1.5)).toBe(false); // the archway
    expect(at(10, 6)).toBe(true); // wall above it
    expect(at(5, 1.5)).toBe(true); // wall beside it
    expect(at(10, 2.99)).toBe(false);
    expect(at(10, 3.01)).toBe(true);
  });

  it('the passage has plain side walls (no window bands) up to the clear height, facing into it', () => {
    // Window walls never run along the passage.
    expect(
      all.filter(
        (w) =>
          Math.abs(w.nz) < 1e-6 &&
          w.v.every((q) => Math.abs(q[0] - 8) < 1e-6 || Math.abs(q[0] - 12) < 1e-6),
      ),
    ).toEqual([]);
    const sides = walls(geo, PART_GABLE).filter(
      (w) =>
        Math.abs(w.nz) < 1e-6 &&
        w.v.every((q) => Math.abs(q[0] - 8) < 1e-6 || Math.abs(q[0] - 12) < 1e-6),
    );
    expect(sides.length).toBe(4); // two quads
    for (const w of sides) {
      const x = w.v[0]![0];
      expect(Math.sign(w.nx)).toBe(x < 10 ? 1 : -1);
      expect(Math.max(...w.v.map((q) => q[1]))).toBeCloseTo(3);
    }
  });

  it('a ceiling closes the passage at the clear height', () => {
    const p = geo.getAttribute('position');
    const n = geo.getAttribute('normal');
    const idx = geo.getIndex()!;
    let area = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      if (n.getY(a) > -0.99) continue;
      expect(p.getY(a)).toBeCloseTo(3, 6);
      const ux = p.getX(b) - p.getX(a);
      const uz = p.getZ(b) - p.getZ(a);
      const vx = p.getX(c) - p.getX(a);
      const vz = p.getZ(c) - p.getZ(a);
      const cy = uz * vx - ux * vz;
      expect(cy).toBeLessThan(0); // faces down
      area += -cy / 2;
    }
    expect(area).toBeCloseTo(40, 3); // 4 m × 10 m
  });

  it('a building without passages is unchanged', () => {
    const plain = buildBuildingsGeometry([hall([])]);
    expect(walls(plain).filter((w) => w.v.every((q) => Math.abs(q[2]) < 1e-6)).length).toBe(2);
  });

  it('a part rising over a passage starts its lintel face at its own wall start (no doubled wall)', () => {
    // A tower inside the main outline, across the archway: its walls start at the main roof (12 m).
    const b = hall();
    b.parts = [
      {
        outline: [
          { x: 5, z: 0 },
          { x: 15, z: 0 },
          { x: 15, z: 10 },
          { x: 5, z: 10 },
        ],
        holes: [],
        height: 20,
        minHeight: 0,
      },
    ];
    const front2 = walls(buildBuildingsGeometry([b])).filter((w) =>
      w.v.every((q) => Math.abs(q[2]) < 1e-6),
    );
    const hits = (x: number, y: number) =>
      front2.filter((w) =>
        covers(
          w.v.map((q) => [q[0], q[1], 0]),
          x,
          y,
        ),
      ).length;
    expect(hits(10.3, 6.7)).toBe(1); // the main wall's lintel face only
    expect(hits(10.3, 15.7)).toBe(1); // the tower above the main roof
  });
});
