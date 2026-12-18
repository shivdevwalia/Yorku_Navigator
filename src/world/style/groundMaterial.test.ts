import { describe, expect, it } from 'vitest';
import { LANDUSE_STYLE, PATH_STYLE } from '../groundLayers';
import { LAYER_PULL, pulledDistance } from './groundMaterial';

/** Depth-buffer step (m) at view distance d for a 24-bit buffer and near plane n (far ≫ near). */
const depthStep = (d: number, near: number) => (d * d) / (near * 2 ** 24);

describe('ground layer depth pull (MODE-13)', () => {
  it('keeps every stacked layer in order beyond the depth-buffer step at fly altitudes', () => {
    const lifts = [
      0,
      ...Object.values(LANDUSE_STYLE).map((s) => s.lift),
      ...Object.values(PATH_STYLE).map((s) => s.lift),
      0.2,
    ].sort((a, b) => a - b);
    // Fly mode at 250 m uses a ~5 m near plane; look out to the 2.5 km far plane.
    for (const d of [300, 1000, 2500]) {
      for (let i = 1; i < lifts.length; i++) {
        if (lifts[i] === lifts[i - 1]) continue;
        const gap = pulledDistance(d, lifts[i - 1]!) - pulledDistance(d, lifts[i]!);
        expect(gap).toBeGreaterThan(depthStep(d, 5));
      }
    }
  });
  it('barely moves layers next to the character', () => {
    expect(10 - pulledDistance(10, 0.2)).toBeLessThan(0.07);
    expect(LAYER_PULL).toBeLessThan(0.05);
  });
});
