import { describe, expect, it } from 'vitest';
import {
  buildBuildingsGeometry,
  buildingClass,
  buildingLook,
  CLASS_COMMERCIAL,
  CLASS_INSTITUTION,
  CLASS_SMALL,
  insetRing,
  LIP_WIDTH,
  PARAPET,
  PART_ROOF,
  SKIRT,
} from './buildingMesh';
import type { WorldBuilding } from './worldData';

function box(
  id: string,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  height: number,
  holes = false,
): WorldBuilding {
  const outline = [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
  const hole = holes
    ? [
        { x: x0 + 3, z: z0 + 3 },
        { x: x0 + 3, z: z1 - 3 },
        { x: x1 - 3, z: z1 - 3 },
        { x: x1 - 3, z: z0 + 3 },
      ]
    : [];
  return {
    id,
    name: id,
    named: false,
    code: null,
    buildingType: 'university',
    outline,
    holes: hole.length ? [hole] : [],
    height,
    base: 2,
    top: 2 + height,
    centroid: { x: (x0 + x1) / 2, z: (z0 + z1) / 2 },
    area: (x1 - x0) * (z1 - z0),
    entrances: [],
    parts: [],
  };
}

describe('buildBuildingsGeometry', () => {
  it('merges buildings into one geometry with per-building indices', () => {
    const geo = buildBuildingsGeometry([box('w1', 0, 0, 10, 10, 12), box('w2', 20, 0, 30, 10, 8)]);
    const info = geo.getAttribute('aInfo');
    const ids = new Set<number>();
    for (let i = 0; i < info.count; i++) ids.add(info.getX(i));
    expect([...ids].sort()).toEqual([0, 1]);
    // 4 walls × 4 verts + 4 roof verts + 4 edges × 8 parapet verts each.
    expect(geo.getAttribute('position').count).toBe(2 * (16 + 4 + 32));
    // 4 walls × 2 triangles + 2 roof triangles + 4 edges × 4 parapet triangles each.
    expect(geo.getIndex()!.count).toBe(2 * (10 + 16) * 3);
  });

  it('draws the main outline plus the parts that rise above it', () => {
    const b = box('w1', 0, 0, 10, 10, 12);
    const part = (x0: number, x1: number, height: number) => ({
      outline: [
        { x: x0, z: 0 },
        { x: x1, z: 0 },
        { x: x1, z: 10 },
        { x: x0, z: 10 },
      ],
      holes: [],
      height,
      minHeight: 0,
    });
    b.parts = [part(0, 5, 6), part(5, 10, 20)];
    const geo = buildBuildingsGeometry([b]);
    // Main block (52 verts) + the 20 m part (20 verts: plain roof). The 6 m part is inside the main
    // block and below its roof, so it is not drawn at all.
    expect(geo.getAttribute('position').count).toBe(52 + 20);
    geo.computeBoundingBox();
    expect(geo.boundingBox!.max.y).toBeCloseTo(2 + 20);
    const info = geo.getAttribute('aInfo');
    for (let i = 0; i < info.count; i++) expect(info.getX(i)).toBe(0);
  });

  it('starts a part inside the main outline at the main roof; overhangs outside it stay as they are', () => {
    const b = box('w1', 0, 0, 10, 10, 12);
    const rect = (x0: number, x1: number, minHeight: number, height: number) => ({
      outline: [
        { x: x0, z: 0 },
        { x: x1, z: 0 },
        { x: x1, z: 10 },
        { x: x0, z: 10 },
      ],
      holes: [],
      height,
      minHeight,
    });
    b.parts = [rect(5, 10, 0, 20)];
    let geo = buildBuildingsGeometry([b]);
    geo.computeBoundingBox();
    const ys: number[] = [];
    const pos = geo.getAttribute('position');
    const info = geo.getAttribute('aInfo');
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 14.5) ys.push(pos.getY(i));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(14 - 1e-6); // nothing of the part below the main roof
    // An overhang beyond the outline keeps its own underside.
    b.parts = [rect(10, 20, 4, 9)];
    geo = buildBuildingsGeometry([b]);
    const p2 = geo.getAttribute('position');
    let low = Infinity;
    for (let i = 0; i < p2.count; i++) if (p2.getX(i) > 12) low = Math.min(low, p2.getY(i));
    expect(low).toBeCloseTo(2 + 4);
    expect(info.count).toBeGreaterThan(0);
  });

  it('sits on the ground (skirt below base) and reaches the roof height', () => {
    const geo = buildBuildingsGeometry([box('w1', 0, 0, 10, 10, 12)]);
    geo.computeBoundingBox();
    expect(geo.boundingBox!.min.y).toBeCloseTo(2 - SKIRT);
    expect(geo.boundingBox!.max.y).toBeCloseTo(14);
  });

  it('all triangles face along their vertex normals (walls outward, roofs up), holes face inward', () => {
    for (const hole of [false, true]) {
      const geo = buildBuildingsGeometry([box('w1', 0, 0, 20, 20, 12, hole)]);
      const p = geo.getAttribute('position');
      const n = geo.getAttribute('normal');
      const idx = geo.getIndex()!;
      for (let i = 0; i < idx.count; i += 3) {
        const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
        const ux = p.getX(b) - p.getX(a);
        const uy = p.getY(b) - p.getY(a);
        const uz = p.getZ(b) - p.getZ(a);
        const vx = p.getX(c) - p.getX(a);
        const vy = p.getY(c) - p.getY(a);
        const vz = p.getZ(c) - p.getZ(a);
        const cx = uy * vz - uz * vy;
        const cy = uz * vx - ux * vz;
        const cz = ux * vy - uy * vx;
        const dot = cx * n.getX(a) + cy * n.getY(a) + cz * n.getZ(a);
        expect(dot).toBeGreaterThan(0);
      }
      // Wall normals of the outer ring point away from the building centre.
      for (let i = 0; i < p.count; i++) {
        if (n.getY(i) === 0 && Math.abs(p.getX(i)) < 0.01 && Math.abs(n.getX(i)) > 0.5)
          expect(n.getX(i)).toBeLessThan(0);
      }
    }
  });

  it('closes raised slabs (canopies, overhangs) with an underside facing down; ground volumes get none', () => {
    /** Area (m²) of down-facing triangles at height y, checking each is wound to face down. */
    const undersideArea = (geo: ReturnType<typeof buildBuildingsGeometry>, y: number) => {
      const p = geo.getAttribute('position');
      const n = geo.getAttribute('normal');
      const idx = geo.getIndex()!;
      let area = 0;
      for (let i = 0; i < idx.count; i += 3) {
        const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
        if (n.getY(a) > -0.99) continue;
        expect(p.getY(a)).toBeCloseTo(y, 6);
        const ux = p.getX(b) - p.getX(a);
        const uz = p.getZ(b) - p.getZ(a);
        const vx = p.getX(c) - p.getX(a);
        const vz = p.getZ(c) - p.getZ(a);
        const cy = uz * vx - ux * vz; // y of (b − a) × (c − a)
        expect(cy).toBeLessThan(0); // wound to face down: visible from below
        area += -cy / 2;
      }
      return area;
    };
    // `building=roof` 6 m high: a slab from canopyUnderside(6) = 5 m to 6 m above the base (2).
    const canopy = { ...box('c1', 0, 0, 10, 8, 6, true), buildingType: 'roof' };
    expect(undersideArea(buildBuildingsGeometry([canopy]), 7)).toBeCloseTo(80 - 4 * 2, 3);
    // An overhang part (minHeight 4) gets an underside too.
    const over = box('o1', 0, 0, 10, 10, 12);
    over.parts = [
      {
        outline: [
          { x: 10, z: 0 },
          { x: 16, z: 0 },
          { x: 16, z: 10 },
          { x: 10, z: 10 },
        ],
        holes: [],
        height: 12,
        minHeight: 4,
      },
    ];
    expect(undersideArea(buildBuildingsGeometry([over]), 6)).toBeCloseTo(60, 3);
    // A building on the ground has no down-facing faces.
    expect(undersideArea(buildBuildingsGeometry([box('g', 0, 0, 10, 10, 12)]), 0)).toBe(0);
  });

  it('puts the roof slightly under the wall tops (parapet) for tall buildings', () => {
    const geo = buildBuildingsGeometry([box('w1', 0, 0, 10, 10, 12)]);
    const p = geo.getAttribute('position');
    const info = geo.getAttribute('aInfo');
    let roofVerts = 0;
    for (let i = 0; i < p.count; i++)
      if (info.getW(i) === PART_ROOF) {
        roofVerts++;
        expect(p.getY(i)).toBeCloseTo(14 - PARAPET);
      }
    expect(roofVerts).toBe(4);
  });

  it('insets the roof from the walls by the lip width and caps the parapet at wall height', () => {
    const geo = buildBuildingsGeometry([box('w1', 0, 0, 10, 10, 12)]);
    const p = geo.getAttribute('position');
    const info = geo.getAttribute('aInfo');
    for (let i = 0; i < p.count; i++) {
      if (info.getW(i) === PART_ROOF) {
        expect(Math.min(p.getX(i), 10 - p.getX(i))).toBeCloseTo(LIP_WIDTH);
        expect(Math.min(p.getZ(i), 10 - p.getZ(i))).toBeCloseTo(LIP_WIDTH);
      }
    }
    // Small buildings (< 60 m²) keep a plain roof: 4 walls × 4 + 4 roof verts, no lip.
    const small = buildBuildingsGeometry([box('s1', 0, 0, 6, 6, 12)]);
    expect(small.getAttribute('position').count).toBe(20);
  });

  it('insetRing moves a ring towards the solid, and hole rings away from the hole', () => {
    const sq = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
      { x: 0, z: 10 },
    ];
    for (const r of [sq, [...sq].reverse()]) {
      const inner = insetRing(r, 1, 1);
      for (const v of inner) {
        expect(Math.min(v.x, 10 - v.x)).toBeCloseTo(1);
        expect(Math.min(v.z, 10 - v.z)).toBeCloseTo(1);
      }
    }
    const hole = insetRing(sq, 1, -1); // a courtyard: the solid is outside, so the ring grows
    for (const v of hole) {
      expect(Math.max(-v.x, v.x - 10)).toBeCloseTo(1);
    }
  });

  it('classifies buildings for window variation', () => {
    expect(buildingClass({ buildingType: 'semidetached_house' })).toBe(CLASS_SMALL);
    expect(buildingClass({ buildingType: 'garage' })).toBe(CLASS_SMALL);
    expect(buildingClass({ buildingType: 'university' })).toBe(CLASS_INSTITUTION);
    expect(buildingClass({ buildingType: 'retail' })).toBe(CLASS_COMMERCIAL);
    expect(buildingClass({ buildingType: 'yes', area: 2000 })).toBe(CLASS_INSTITUTION);
    expect(buildingClass({ buildingType: 'yes', area: 50 })).toBe(CLASS_SMALL);
  });

  it('is deterministic and varies between buildings', () => {
    const a = buildingLook({ id: 'w123', buildingType: 'university', height: 12 });
    const b = buildingLook({ id: 'w123', buildingType: 'university', height: 12 });
    expect(a.color.getHex()).toBe(b.color.getHex());
    const colors = new Set(
      Array.from({ length: 40 }, (_, i) =>
        buildingLook({ id: `w${i * 7919}`, buildingType: 'university', height: 12 }).color.getHex(),
      ),
    );
    expect(colors.size).toBeGreaterThan(8);
  });
});
