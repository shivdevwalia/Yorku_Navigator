import { describe, expect, it } from 'vitest';
import { LABEL_COLORS, contrastRatio, over } from './labelStyle';

// Typical backdrops: night sky/ground, dark roof, mid grass, snow, bright sky.
const BACKDROPS = ['#000000', '#0b1020', '#3b4a36', '#7a8a6a', '#ffffff', '#cfe6ff'];

describe('3D label contrast', () => {
  for (const mode of ['normal', 'high'] as const) {
    it(`${mode}: ≥ 4.5:1 over every backdrop`, () => {
      const c = LABEL_COLORS[mode];
      for (const bd of BACKDROPS) {
        const pill = over(c.bg, bd, c.bgAlpha);
        expect(contrastRatio(c.fg, pill), `${mode} over ${bd}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  it('plaque text (white on navy) passes', () => {
    expect(contrastRatio('#ffffff', '#1b2547')).toBeGreaterThanOrEqual(4.5);
  });
});
