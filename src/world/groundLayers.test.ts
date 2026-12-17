import { describe, expect, it } from 'vitest';
import {
  buildLanduseGeometry,
  buildPathGeometries,
  resamplePolyline,
  subdivideTriangle,
  triangulatePolygon,
  zebraCrossings,
} from './groundLayers';
import { Terrain } from './terrain';

const flat = new Terrain(
  { x0: -100, z0: -100, spacing: 8, width: 26, height: 26 },
  new Float32Array(26 * 26),
);
const sq = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

function triArea(a: number[]): number {
  return Math.abs((a[2]! - a[0]!) * (a[5]! - a[1]!) - (a[4]! - a[0]!) * (a[3]! - a[1]!)) / 2;
}

describe('ground layers', () => {
  it('triangulates a polygon with a hole to the right area', () => {
    const tris = triangulatePolygon(sq(0, 0, 20, 20), [sq(5, 5, 10, 10)]);
    const area = tris.reduce((s, t) => s + triArea(t), 0);
    expect(area).toBeCloseTo(400 - 25, 3);
  });

  it('subdivision preserves area and caps the edge length', () => {
    const out: [number, number, number, number, number, number][] = [];
    subdivideTriangle([0, 0, 40, 0, 0, 30], 8, out);
    expect(out.length).toBeGreaterThan(4);
    expect(out.reduce((s, t) => s + triArea(t), 0)).toBeCloseTo(600, 3);
    for (const t of out) {
      expect(Math.hypot(t[2] - t[0], t[3] - t[1])).toBeLessThanOrEqual(8 + 1e-9);
      expect(Math.hypot(t[4] - t[2], t[5] - t[3])).toBeLessThanOrEqual(8 + 1e-9);
      expect(Math.hypot(t[0] - t[4], t[1] - t[5])).toBeLessThanOrEqual(8 + 1e-9);
    }
  });

  it('land use triangles face up and sit just above the terrain', () => {
    const geo = buildLanduseGeometry(
      [{ id: 'w1', kind: 'parking', outline: sq(0, 0, 30, 20), holes: [] }],
      flat,
    );
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i += 3) {
      const ux = p.getX(i + 1) - p.getX(i);
      const uz = p.getZ(i + 1) - p.getZ(i);
      const vx = p.getX(i + 2) - p.getX(i);
      const vz = p.getZ(i + 2) - p.getZ(i);
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
      expect(p.getY(i)).toBeGreaterThan(0);
      expect(p.getY(i)).toBeLessThan(0.3);
    }
  });

  it('resamples long segments', () => {
    const line = resamplePolyline([0, 0, 20, 0], 5);
    expect(line.length).toBe(5);
    expect(line[4]!.x).toBeCloseTo(20);
  });

  it('builds ribbons of the right width and skips tunnels', () => {
    const { surface, marks } = buildPathGeometries(
      [
        { kind: 'road', pts: [0, 0, 20, 0], layer: 0 },
        { kind: 'footway', pts: [0, 10, 20, 10], layer: -1 },
        { kind: 'crossing', pts: [0, 30, 0, 38], layer: 0 },
      ],
      flat,
    );
    const p = surface.getAttribute('position');
    // Road: 7 m wide ribbon along x, so z spans [-3.5, 3.5].
    let zMin = Infinity;
    let zMax = -Infinity;
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) < 20) {
        zMin = Math.min(zMin, p.getZ(i));
        zMax = Math.max(zMax, p.getZ(i));
      }
    }
    expect(zMax - zMin).toBeCloseTo(7, 5);
    // The tunnelled footway at z = 10 is not drawn.
    for (let i = 0; i < p.count; i++) expect(Math.abs(p.getZ(i) - 10)).toBeGreaterThan(1);
    expect(marks.getAttribute('position').count).toBeGreaterThan(0);
  });
});

describe('crosswalk dedupe (WORLD-10)', () => {
  const line = (x0: number, z0: number, x1: number, z1: number) => [
    { x: x0, z: z0 },
    { x: x1, z: z1 },
  ];
  it('stripes only one of several overlapping / fanned crossings', () => {
    const keep = zebraCrossings(
      [
        line(0, 0, 16, 0), // longest: kept
        line(0, 1, 15, 1.5), // almost the same way: dropped
        line(2, -5, 12, 5), // fanned across the first: dropped
      ],
      3.6,
    );
    expect(keep).toEqual([true, false, false]);
  });
  it('keeps separate crossings and ones that only touch at a corner', () => {
    const keep = zebraCrossings(
      [line(0, 0, 14, 0), line(40, 0, 54, 0), line(-2, 2, -2, 16)],
      3.6,
    );
    expect(keep).toEqual([true, true, true]);
  });
});
