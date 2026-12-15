import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../../public/data/buildings.json?raw';
import { buildBuildingsGeometry } from '../buildingMesh';
import { pointInPolygon } from '../collision';
import { Terrain } from '../terrain';
import { parseWorldBuildings } from '../worldData';
import type { WorldBuilding } from '../worldData';
import type { Vec2 } from '../WorldQuery';
import { LandmarkBuilder, PART_PLAIN, plainMat, wallMat } from './builder';
import { patchLandmarkFragment } from './landmarkMaterial';
import { buildLandmarks, LANDMARK_IDS, LANDMARKS, withoutLandmarks } from './registry';
import { safeInset } from './shapes';

/** The real campus buildings on flat terrain (landmarks only need `base`). */
const flat = new Terrain(
  { x0: -2000, z0: -2000, spacing: 4000, width: 2, height: 2 },
  new Float32Array(4).fill(-1.25),
);
const real = parseWorldBuildings(JSON.parse(buildingsRaw), flat).buildings;

function distToRing(p: Vec2, ring: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(
      0,
      Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)),
    );
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t)));
  }
  return best;
}

const square = (c: number, h: number): Vec2[] => [
  { x: c - h, z: c - h },
  { x: c + h, z: c - h },
  { x: c + h, z: c + h },
  { x: c - h, z: c + h },
];

describe('LandmarkBuilder', () => {
  it('builds a closed prism with outward unit normals and ink-hull data', () => {
    const g = new LandmarkBuilder();
    g.begin(7, 2);
    g.prism(square(0, 5), [], 0, 10, wallMat('#ffffff'));
    // 4 wall quads + the roof (2 triangles) = 10 triangles, 3 vertices each.
    expect(g.triangleCount).toBe(10);
    expect(g.vertexCount).toBe(30);
    const geo = g.toGeometry();
    const n = geo.getAttribute('normal');
    const p = geo.getAttribute('position');
    const info = geo.getAttribute('aInfo');
    for (let i = 0; i < n.count; i++) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
      expect(info.getX(i)).toBe(7);
      expect(info.getY(i)).toBe(2);
    }
    // Wall normals point away from the centre.
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(n.getY(i)) < 0.5) {
        expect(n.getX(i) * p.getX(i) + n.getZ(i) * p.getZ(i)).toBeGreaterThan(0);
      }
    }
    expect(geo.getAttribute('aSmooth').count).toBe(p.count);
  });

  it('flags plain surfaces with the landmark part code', () => {
    const g = new LandmarkBuilder();
    g.begin(0, 0);
    g.cap(square(0, 2), [], 1, plainMat('#ff0000'));
    const info = g.toGeometry().getAttribute('aInfo');
    expect(info.getW(0)).toBe(PART_PLAIN);
  });

  it('winds domes, lofts and caps so the geometric normal faces the hint', () => {
    const g = new LandmarkBuilder();
    g.begin(0, 0);
    g.dome(0, 0, 5, 0, 3, 12, 3, plainMat('#00ff00'));
    const geo = g.toGeometry();
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    const idx = geo.getIndex()!;
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t);
      const b = idx.getX(t + 1);
      const c = idx.getX(t + 2);
      const ux = pos.getX(b) - pos.getX(a);
      const uy = pos.getY(b) - pos.getY(a);
      const uz = pos.getZ(b) - pos.getZ(a);
      const vx = pos.getX(c) - pos.getX(a);
      const vy = pos.getY(c) - pos.getY(a);
      const vz = pos.getZ(c) - pos.getZ(a);
      const cx = uy * vz - uz * vy;
      const cy = uz * vx - ux * vz;
      const cz = ux * vy - uy * vx;
      expect(cx * nor.getX(a) + cy * nor.getY(a) + cz * nor.getZ(a)).toBeGreaterThan(0);
      // A dome's surface faces up and away from its axis.
      expect(nor.getY(a)).toBeGreaterThanOrEqual(-1e-6);
    }
  });
});

describe('safeInset', () => {
  it('shrinks a square and rejects a collapse', () => {
    const sq = square(0, 10);
    const r = safeInset(sq, 2)!;
    expect(r).not.toBeNull();
    expect(Math.max(...r.map((p) => p.x))).toBeCloseTo(8, 3);
    expect(safeInset(sq, 30)).toBeNull();
  });
});

describe('landmark registry on the real campus data', () => {
  it('finds every registered landmark building', () => {
    const ids = new Set(real.map((b) => b.id));
    for (const id of LANDMARK_IDS) expect(ids.has(id), id).toBe(true);
    expect(LANDMARK_IDS.size).toBeGreaterThanOrEqual(10);
  });

  const result = buildLandmarks(real);

  it('builds all of them into one geometry with valid attributes', () => {
    expect(result.built.size).toBe(LANDMARK_IDS.size);
    const geo = result.geometry!;
    for (const name of ['position', 'normal', 'color', 'aInfo', 'aSmooth']) {
      const arr = geo.getAttribute(name).array as Float32Array;
      expect(arr.length).toBeGreaterThan(0);
      for (let i = 0; i < arr.length; i++) {
        if (!Number.isFinite(arr[i]!)) throw new Error(`${name}[${i}] is not finite`);
      }
    }
    const count = geo.getAttribute('position').count;
    const idx = geo.getIndex()!;
    for (let i = 0; i < idx.count; i++) expect(idx.getX(i)).toBeLessThan(count);
    // One merged mesh must stay cheap on an integrated GPU.
    expect(result.triangles).toBeLessThan(60000);
  });

  it('tags each building with its index in the building list (route highlight)', () => {
    const geo = result.geometry!;
    const info = geo.getAttribute('aInfo');
    const seen = new Set<number>();
    for (let i = 0; i < info.count; i++) seen.add(info.getX(i));
    const expected = new Set(real.flatMap((b, i) => (LANDMARK_IDS.has(b.id) ? [i] : [])));
    expect(seen).toEqual(expected);
  });

  for (const id of Object.keys(LANDMARKS)) {
    const b = real.find((x) => x.id === id) as WorldBuilding;
    it(`${b.name} (${id}): footprint, height and triangle budget`, () => {
      const g = new LandmarkBuilder();
      g.begin(0, b.base);
      LANDMARKS[id]!(b, g);
      expect(g.triangleCount).toBeGreaterThan(20);
      expect(g.triangleCount).toBeLessThan(12000);
      const tallest = Math.max(b.height, ...b.parts.map((p) => p.height));
      let outside = 0;
      for (let i = 0; i < g.pos.length; i += 3) {
        const p = { x: g.pos[i]!, z: g.pos[i + 2]! };
        const y = g.pos[i + 1]!;
        // Nothing sinks below the skirt or towers more than a roof feature over the real height.
        expect(y).toBeGreaterThanOrEqual(b.base - 0.7);
        expect(y).toBeLessThanOrEqual(b.base + tallest + 9);
        const rings = [b.outline, ...b.parts.map((q) => q.outline)];
        const inside = rings.some((r) => pointInPolygon(p, r) || distToRing(p, r) < 0.8);
        if (!inside) outside++;
      }
      // Footprint matches the real outline: every vertex is inside it (or within 0.8 m of its edge).
      expect(outside).toBe(0);
    });
  }
});

describe('generic mesh without landmarks', () => {
  it('keeps list order and index, and emits nothing for the emptied landmarks', () => {
    const stripped = withoutLandmarks(real);
    expect(stripped).toHaveLength(real.length);
    stripped.forEach((b, i) => expect(b.id).toBe(real[i]!.id));
    const onlyLandmarks = stripped.filter((b) => LANDMARK_IDS.has(b.id));
    expect(buildBuildingsGeometry(onlyLandmarks).getAttribute('position').count).toBe(0);
    const generic = stripped.filter((b) => !LANDMARK_IDS.has(b.id)).slice(0, 5);
    expect(buildBuildingsGeometry(generic).getAttribute('position').count).toBeGreaterThan(0);
  });
});

describe('landmark shader patch', () => {
  it('adds the plain-surface override before the emissive chunk', () => {
    const out = patchLandmarkFragment(
      'a\n#include <color_fragment>\nb\n#include <emissivemap_fragment>',
    );
    expect(out).toContain('vec3 lmPlain = diffuseColor.rgb;');
    expect(out.indexOf('vec3 lmPlain')).toBeLessThan(out.indexOf('vBInfo.w > 3.5'));
    expect(out.indexOf('vBInfo.w > 3.5')).toBeLessThan(
      out.lastIndexOf('#include <emissivemap_fragment>'),
    );
  });
});
