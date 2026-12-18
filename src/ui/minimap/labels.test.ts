import { describe, expect, it } from 'vitest';
import { bigMapLabelMinArea, boxesOverlap, placeLabels, ringCentroid } from './labels';

describe('placeLabels', () => {
  const c = (text: string, x: number, y: number, w = 40, h = 14) => ({ text, x, y, w, h });

  it('keeps the first of two overlapping labels (priority order)', () => {
    const out = placeLabels([c('Big', 100, 100), c('Small', 110, 104)], 400, 400);
    expect(out.map((l) => l.text)).toEqual(['Big']);
  });

  it('keeps labels that are apart', () => {
    const out = placeLabels([c('A', 100, 100), c('B', 100, 130)], 400, 400);
    expect(out).toHaveLength(2);
  });

  it('drops labels that would be cut by the view edge', () => {
    expect(placeLabels([c('Edge', 10, 100)], 400, 400)).toHaveLength(0);
    expect(placeLabels([c('Edge', 100, 395)], 400, 400)).toHaveLength(0);
  });

  it('avoids reserved boxes (markers, controls)', () => {
    const out = placeLabels([c('Under pin', 100, 100)], 400, 400, [
      { x: 100, y: 95, w: 16, h: 16 },
    ]);
    expect(out).toHaveLength(0);
  });

  it('boxesOverlap respects padding', () => {
    const a = { x: 0, y: 0, w: 10, h: 10 };
    const b = { x: 12, y: 0, w: 10, h: 10 };
    expect(boxesOverlap(a, b)).toBe(false);
    expect(boxesOverlap(a, b, 3)).toBe(true);
  });
});

describe('ringCentroid', () => {
  it('finds the centre of a square', () => {
    const sq = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
      { x: 0, z: 10 },
    ];
    const p = ringCentroid(sq);
    expect(p.x).toBeCloseTo(5);
    expect(p.z).toBeCloseTo(5);
  });

  it('falls back to the vertex mean for a degenerate ring', () => {
    const p = ringCentroid([
      { x: 0, z: 0 },
      { x: 4, z: 0 },
    ]);
    expect(p).toEqual({ x: 2, z: 0 });
  });
});

describe('bigMapLabelMinArea', () => {
  it('shows more labels as you zoom in', () => {
    expect(bigMapLabelMinArea(6)).toBe(Infinity);
    expect(bigMapLabelMinArea(2)).toBeGreaterThan(bigMapLabelMinArea(1.2));
    expect(bigMapLabelMinArea(0.5)).toBe(0);
  });
});
