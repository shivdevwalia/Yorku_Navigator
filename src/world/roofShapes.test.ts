import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildBuildingsGeometry,
  PART_GABLE,
  PART_ROOFBOX,
  PART_ROOF_TILE,
} from './buildingMesh';
import {
  normaliseRoofShape,
  orientedBox,
  pointInRing,
  resolveRoof,
  rooftopBoxes,
  type RoofSource,
} from './roofShapes';
import type { WorldBuilding } from './worldData';

const rect = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

function house(over: Partial<WorldBuilding> = {}, w = 12, d = 8): WorldBuilding {
  const outline = rect(0, 0, w, d);
  return {
    id: 'w42',
    name: 'w42',
    named: false,
    code: null,
    buildingType: 'detached',
    outline,
    holes: [],
    height: 8,
    base: 1,
    top: 9,
    centroid: { x: w / 2, z: d / 2 },
    area: w * d,
    entrances: [],
    parts: [],
    ...over,
  };
}

const src = (b: WorldBuilding): RoofSource => ({
  id: b.id,
  buildingType: b.buildingType,
  height: b.height,
  area: b.area,
  outline: b.outline,
  holes: b.holes,
  partCount: b.parts.length,
  roofShape: b.roofShape,
  roofHeight: b.roofHeight,
  roofLevels: b.roofLevels,
  roofColour: b.roofColour,
});

describe('roof shape resolution', () => {
  it('maps OSM values', () => {
    expect(normaliseRoofShape('gabled')).toBe('gabled');
    expect(normaliseRoofShape('half-hipped')).toBe('hipped');
    expect(normaliseRoofShape('lean_to')).toBe('skillion');
    expect(normaliseRoofShape('round')).toBe('dome');
    expect(normaliseRoofShape('weird')).toBeNull();
    expect(normaliseRoofShape(null)).toBeNull();
  });

  it('fits an oriented box to a rotated rectangle', () => {
    const a = 0.6;
    const ring = [
      [0, 0],
      [20, 0],
      [20, 6],
      [0, 6],
    ].map(([x, z]) => ({
      x: x! * Math.cos(a) - z! * Math.sin(a),
      z: x! * Math.sin(a) + z! * Math.cos(a),
    }));
    const box = orientedBox(ring);
    expect(box.hl).toBeCloseTo(10);
    expect(box.hw).toBeCloseTo(3);
    expect(Math.abs(box.ux * Math.cos(a) + box.uz * Math.sin(a))).toBeCloseTo(1);
  });

  it('gives houses pitched roofs, large university buildings flat ones', () => {
    const kinds = new Set<string>();
    for (let i = 0; i < 40; i++) kinds.add(resolveRoof(src(house({ id: `w${i * 101}` }))).kind);
    expect(kinds.has('gabled')).toBe(true);
    expect(kinds.has('hipped')).toBe(true);
    const uni = house({ buildingType: 'university', area: 5000 });
    expect(resolveRoof(src(uni)).kind).toBe('flat');
  });

  it('keeps explicit OSM shape, height and colour; falls back to flat for odd footprints', () => {
    const b = house({
      buildingType: 'university',
      roofShape: 'pyramidal',
      roofHeight: 3,
      roofColour: '#112233',
    });
    const r = resolveRoof(src(b));
    expect(r.kind).toBe('pyramidal');
    expect(r.height).toBeCloseTo(3);
    expect(r.colour).toBe('#112233');
    // L-shape: low fill of its oriented box.
    const l = house({
      roofShape: 'gabled',
      outline: [
        { x: 0, z: 0 },
        { x: 12, z: 0 },
        { x: 12, z: 3 },
        { x: 3, z: 3 },
        { x: 3, z: 12 },
        { x: 0, z: 12 },
      ],
      area: 63,
    });
    expect(resolveRoof(src(l)).kind).toBe('flat');
    const withParts = house({
      roofShape: 'gabled',
      parts: [{ outline: rect(0, 0, 5, 5), holes: [], height: 12, minHeight: 0 }],
    });
    expect(resolveRoof(src(withParts)).kind).toBe('flat');
  });
});

describe('pitched roofs in the building mesh', () => {
  for (const shape of ['gabled', 'hipped', 'pyramidal', 'skillion', 'dome']) {
    it(`${shape}: peaks at the building height, roofs face up, faces follow their normals`, () => {
      const b = house({ roofShape: shape });
      const geo = buildBuildingsGeometry([b]);
      geo.computeBoundingBox();
      expect(geo.boundingBox!.max.y).toBeCloseTo(b.base + b.height, 1);
      const p = geo.getAttribute('position');
      const n = geo.getAttribute('normal');
      const info = geo.getAttribute('aInfo');
      const idx = geo.getIndex()!;
      let tiles = 0;
      for (let i = 0; i < p.count; i++) if (info.getW(i) === PART_ROOF_TILE) tiles++;
      expect(tiles).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < idx.count; i += 3) {
        const [a, c, d] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
        const u = new THREE.Vector3(
          p.getX(c) - p.getX(a),
          p.getY(c) - p.getY(a),
          p.getZ(c) - p.getZ(a),
        );
        const v = new THREE.Vector3(
          p.getX(d) - p.getX(a),
          p.getY(d) - p.getY(a),
          p.getZ(d) - p.getZ(a),
        );
        const cr = u.cross(v);
        if (cr.length() < 1e-9) continue; // degenerate fill triangle
        expect(cr.dot(new THREE.Vector3(n.getX(a), n.getY(a), n.getZ(a)))).toBeGreaterThan(0);
        if (info.getW(a) === PART_ROOF_TILE) expect(n.getY(a)).toBeGreaterThan(0);
      }
    });
  }

  it('a gabled roof has gable ends and a ridge along the middle of the long axis', () => {
    const b = house({ roofShape: 'gabled', roofHeight: 3 });
    const geo = buildBuildingsGeometry([b]);
    const p = geo.getAttribute('position');
    const info = geo.getAttribute('aInfo');
    let gableVerts = 0;
    let ridge = 0;
    for (let i = 0; i < p.count; i++) {
      if (info.getW(i) === PART_GABLE) gableVerts++;
      if (info.getW(i) === PART_ROOF_TILE && Math.abs(p.getY(i) - (b.base + b.height)) < 1e-6) {
        ridge++;
        expect(p.getZ(i)).toBeCloseTo(4);
      }
    }
    expect(gableVerts).toBeGreaterThan(0);
    expect(ridge).toBeGreaterThan(0);
  });
});

describe('rooftop boxes', () => {
  it('are deterministic, stay inside the roof and away from the walls', () => {
    const outline = rect(0, 0, 60, 40);
    const a = rooftopBoxes('w9', outline, [], 2400);
    const b = rooftopBoxes('w9', outline, [], 2400);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(2);
    expect(a.some((x) => x.big)).toBe(true);
    for (const x of a) {
      expect(pointInRing(x.x, x.z, outline)).toBe(true);
      expect(Math.min(x.x, 60 - x.x, x.z, 40 - x.z)).toBeGreaterThan(2);
    }
  });

  it('skip small roofs and courtyards', () => {
    expect(rooftopBoxes('w1', rect(0, 0, 10, 10), [], 100)).toEqual([]);
    const hole = rect(10, 10, 30, 30);
    for (const x of rooftopBoxes('w2', rect(0, 0, 40, 40), [hole], 1200)) {
      expect(pointInRing(x.x, x.z, hole)).toBe(false);
    }
  });

  it('end up in the mesh as rooftop-box faces on big flat roofs', () => {
    const b = house({
      buildingType: 'university',
      height: 14,
      outline: rect(0, 0, 60, 40),
      area: 2400,
    });
    const geo = buildBuildingsGeometry([b]);
    const info = geo.getAttribute('aInfo');
    let boxVerts = 0;
    for (let i = 0; i < info.count; i++) if (info.getW(i) === PART_ROOFBOX) boxVerts++;
    expect(boxVerts).toBeGreaterThan(20);
  });
});
