import { describe, expect, it } from 'vitest';
import { SEASON_LOOKS } from '../season/season';
import {
  TREE_LEAF_DISCARD,
  TREE_VERTEX_PARS,
  leafCellKept,
  treeHash3,
  treeVertexBody,
} from './treeShader';

/** Sample leaf cells over a canopy-sized volume for one tree. */
function keptShare(leaves: number, instanceHash: number): number {
  let kept = 0;
  let total = 0;
  for (let x = -2.5; x <= 2.5; x += 0.45) {
    for (let y = 2; y <= 6; y += 0.45) {
      for (let z = -2.5; z <= 2.5; z += 0.45) {
        total++;
        if (leafCellKept([x, y, z], instanceHash, leaves)) kept++;
      }
    }
  }
  return kept / total;
}

describe('tree leaf cut-out (shared by colour and shadow passes)', () => {
  it('hash is in [0, 1)', () => {
    for (let i = 0; i < 200; i++) {
      const h = treeHash3(i * 1.37, i * 0.71, i * 2.11);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });

  it('keeps every leaf in summer and none at 0', () => {
    expect(keptShare(SEASON_LOOKS.summer.leaves, 0.3)).toBe(1);
    expect(keptShare(0, 0.3)).toBeLessThan(0.01);
  });

  it('winter keeps roughly its leaf share, so the canopy shadow is thin but not absent', () => {
    const share = keptShare(SEASON_LOOKS.winter.leaves, 0.42);
    expect(share).toBeGreaterThan(SEASON_LOOKS.winter.leaves - 0.12);
    expect(share).toBeLessThan(SEASON_LOOKS.winter.leaves + 0.12);
    expect(share).toBeLessThan(keptShare(SEASON_LOOKS.fall.leaves, 0.42));
  });

  it('shader chunks reference the varyings and uniforms both materials declare', () => {
    expect(TREE_LEAF_DISCARD).toContain('uLeaves');
    expect(TREE_LEAF_DISCARD).toContain('vTHash');
    expect(TREE_VERTEX_PARS).toContain('varying float vTHash');
    expect(treeVertexBody(true)).toContain('0.6');
    expect(treeVertexBody(false)).toContain('1.0');
  });
});
