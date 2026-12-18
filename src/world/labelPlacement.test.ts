import { describe, expect, it } from 'vitest';
import {
  characterRect,
  hudExclusions,
  labelRank,
  labelRect,
  onScreen,
  seedPlacement,
  tryPlace,
} from './labelPlacement';
import type { LabelRect } from './labelPlacement';

const rect = (x: number, y: number, w = 80, h = 22): LabelRect => ({
  x0: x,
  y0: y,
  x1: x + w,
  y1: y + h,
});

describe('label placement', () => {
  it('rejects overlapping labels and keeps the first (highest priority) one', () => {
    const placed: LabelRect[] = [];
    expect(tryPlace(placed, rect(100, 100))).toBe(true);
    expect(tryPlace(placed, rect(150, 110))).toBe(false); // overlaps
    expect(tryPlace(placed, rect(100, 122), 0)).toBe(true); // touching is fine without a gap
    expect(tryPlace(placed, rect(100, 124))).toBe(false); // inside the 4 px gap of the one above
    expect(tryPlace(placed, rect(300, 100))).toBe(true);
    expect(placed).toHaveLength(3);
  });

  it('ranks coded buildings before bigger uncoded ones', () => {
    expect(labelRank({ code: 'VH', area: 100 })).toBeGreaterThan(
      labelRank({ code: null, area: 50000 }),
    );
    expect(labelRank({ code: null, area: 900 })).toBeGreaterThan(
      labelRank({ code: null, area: 300 }),
    );
  });
});

describe('labels vs HUD (UI-L1 / WORLD-04 / WALK-06 / MODE-07)', () => {
  const vp = { width: 1600, height: 900 };
  it('pads HUD rects and drops empty, off-screen and full-screen ones', () => {
    const ex = hudExclusions(
      [
        { x0: 540, y0: 12, x1: 1060, y1: 58 }, // search bar
        { x0: 0, y0: 0, x1: 0, y1: 0 }, // display: none
        { x0: -300, y0: 10, x1: -10, y1: 40 }, // off-screen
        { x0: 0, y0: 0, x1: 1600, y1: 900 }, // full-screen container / backdrop
      ],
      vp,
    );
    expect(ex).toEqual([{ x0: 534, y0: 6, x1: 1066, y1: 64 }]);
  });

  it('drops a label under the search bar, in the top band or over the character', () => {
    const hud = hudExclusions([{ x0: 540, y0: 12, x1: 1060, y1: 58 }], vp);
    const char = characterRect({ x: 800, y: 560 }, { x: 800, y: 470 });
    const placed = seedPlacement(hud, vp, char);
    // "Lumbers Building" sliding under the search bar.
    expect(tryPlace(placed, labelRect(600, 50, 140, 22))).toBe(false);
    // In the top band above everything.
    expect(tryPlace(placed, labelRect(200, 6, 140, 22))).toBe(false);
    // Over the character's head.
    expect(tryPlace(placed, labelRect(805, 480, 160, 22))).toBe(false);
    // Free sky to the side is fine.
    expect(tryPlace(placed, labelRect(300, 300, 140, 22))).toBe(true);
  });

  it('rejects labels clipped by a screen edge', () => {
    expect(onScreen(labelRect(30, 300, 140, 22), vp)).toBe(false);
    expect(onScreen(labelRect(1590, 300, 140, 22), vp)).toBe(false);
    expect(onScreen(labelRect(800, 300, 140, 22), vp)).toBe(true);
  });

  it('character rect grows with the on-screen size and has a minimum width', () => {
    const small = characterRect({ x: 100, y: 100 }, { x: 100, y: 90 });
    expect(small.x1 - small.x0).toBe(44);
    const big = characterRect({ x: 100, y: 500 }, { x: 100, y: 300 });
    expect(big.x1 - big.x0).toBeCloseTo(180);
    expect(big.y0).toBeLessThan(300);
  });
});
