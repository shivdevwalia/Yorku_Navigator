import { describe, expect, it } from 'vitest';
import { SEASONS, SEASON_LOOKS } from '../season/season';
import { buildTreeGeometries } from '../treeGeometry';
import {
  PART_BRANCH,
  PART_CANOPY,
  PART_TRUNK,
  TREE_VERTEX_PARS,
  instanceHash,
  partVisible,
  treeHash2,
  treeVertexBody,
} from './treeShader';

describe('tree shader (shared by colour and shadow passes)', () => {
  it('sin-free hash stays in [0, 1) and spreads over the range for campus-sized coordinates', () => {
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 2000; i++) {
      const x = -1200 + ((i * 37.3) % 2400);
      const z = -900 + ((i * 91.7) % 1800);
      const h = instanceHash(x, z);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      buckets[Math.floor(h * 10)]++;
    }
    for (const b of buckets) expect(b).toBeGreaterThan(100);
    expect(treeHash2(3.5, 7.5)).toBe(treeHash2(3.5, 7.5));
  });

  it('winter drops whole deciduous canopies; other seasons keep them solid', () => {
    expect(partVisible(PART_CANOPY, SEASON_LOOKS.winter.leaves)).toBe(false);
    expect(partVisible(PART_TRUNK, SEASON_LOOKS.winter.leaves)).toBe(true);
    expect(partVisible(PART_BRANCH, SEASON_LOOKS.winter.leaves)).toBe(true);
    expect(partVisible(PART_CANOPY, SEASON_LOOKS.winter.leaves, true)).toBe(true);
    for (const s of SEASONS) {
      if (s === 'winter') continue;
      expect(partVisible(PART_CANOPY, SEASON_LOOKS[s].leaves)).toBe(true);
    }
  });

  it('vertex chunk has no constant wind lean and no sin-based hash', () => {
    const body = treeVertexBody(false);
    expect(body).not.toMatch(/\+ 0\.6\)/);
    expect(TREE_VERTEX_PARS).not.toContain('43758');
    expect(TREE_VERTEX_PARS).toContain('attribute float aPart');
    expect(body).toContain('uLeaves');
    expect(treeVertexBody(true)).not.toContain('uLeaves');
    expect(treeVertexBody(true)).toContain('0.6');
  });
});

describe('tree geometry parts', () => {
  const geos = buildTreeGeometries();

  it('every vertex is tagged trunk, canopy or branch', () => {
    for (const g of geos) {
      const a = g.getAttribute('aPart');
      expect(a.count).toBe(g.getAttribute('position').count);
      for (let i = 0; i < a.count; i++) expect([0, 1, 2]).toContain(a.getX(i));
    }
  });

  it('deciduous variants have bare branches hidden inside the canopy; the conifer has none', () => {
    const counts = geos.map((g) => {
      const a = g.getAttribute('aPart');
      let branches = 0;
      for (let i = 0; i < a.count; i++) if (a.getX(i) === PART_BRANCH) branches++;
      return branches;
    });
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[2]).toBeGreaterThan(0);
    expect(counts[1]).toBe(0);
    // Branch tips stay within the canopy's horizontal extent (no twigs poking out of summer trees).
    for (const v of [0, 2]) {
      const g = geos[v]!;
      const a = g.getAttribute('aPart');
      const p = g.getAttribute('position');
      for (let i = 0; i < a.count; i++) {
        if (a.getX(i) !== PART_BRANCH) continue;
        expect(Math.hypot(p.getX(i), p.getZ(i))).toBeLessThan(1.5);
      }
    }
  });

  it('keeps the triangle budget close to the old trees (≤ 75 tris per variant)', () => {
    for (const g of geos) expect(g.getAttribute('position').count / 3).toBeLessThanOrEqual(75);
  });
});
