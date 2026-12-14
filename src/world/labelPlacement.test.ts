import { describe, expect, it } from 'vitest';
import { labelRank, tryPlace } from './labelPlacement';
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
