import { describe, expect, it } from 'vitest';
import { buildTerrainGeometry, decimateTerrain } from './terrainMesh';
import { Terrain } from './terrain';

function ramp(w: number, h: number): Terrain {
  const heights = new Float32Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) heights[r * w + c] = c * 0.5 + r * 0.25;
  return new Terrain({ x0: -20, z0: -10, spacing: 4, width: w, height: h }, heights);
}

describe('terrain mesh', () => {
  it('has one vertex per sample, two triangles per cell and upward normals', () => {
    const t = ramp(9, 7);
    const geo = buildTerrainGeometry(t);
    expect(geo.getAttribute('position').count).toBe(63);
    expect(geo.getIndex()!.count).toBe(8 * 6 * 6);
    const n = geo.getAttribute('normal');
    for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBeGreaterThan(0.5);
  });

  it('triangles face up (counter-clockwise from above)', () => {
    const geo = buildTerrainGeometry(ramp(4, 4));
    const p = geo.getAttribute('position');
    const idx = geo.getIndex()!;
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      const ux = p.getX(b) - p.getX(a);
      const uz = p.getZ(b) - p.getZ(a);
      const vx = p.getX(c) - p.getX(a);
      const vz = p.getZ(c) - p.getZ(a);
      // y component of (b − a) × (c − a) must be positive for an upward face.
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
  });

  it('vertex heights match the terrain and the mesh surface matches meshHeightAt', () => {
    const t = ramp(5, 5);
    const geo = buildTerrainGeometry(t);
    const p = geo.getAttribute('position');
    expect(p.getY(7)).toBeCloseTo(t.heights[7]!);
    // On a planar ramp the mesh and bilinear heights agree everywhere.
    expect(t.meshHeightAt(-13, -2)).toBeCloseTo(t.heightAt(-13, -2), 5);
  });

  it('decimates to a coarser grid with the same extent', () => {
    const t = ramp(9, 9);
    const d = decimateTerrain(t, 2);
    expect(d.meta.width).toBe(5);
    expect(d.meta.spacing).toBe(8);
    expect(d.bounds.maxX).toBeCloseTo(t.bounds.maxX);
    expect(d.heightAt(0, 0)).toBeCloseTo(t.heightAt(0, 0), 5);
  });
});
