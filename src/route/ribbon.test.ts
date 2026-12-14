import { describe, expect, it } from 'vitest';
import { buildRibbon } from './ribbon';

describe('buildRibbon', () => {
  it('builds a strip along a straight line, draped on the terrain', () => {
    const r = buildRibbon(
      [
        [0, 0],
        [10, 0],
      ],
      (x) => x * 0.1,
      { width: 2, lift: 0.5, maxSegment: 5 },
    );
    // 3 points (0, 5, 10) x 2 sides
    expect(r.dist.length).toBe(6);
    expect(r.indices.length).toBe(12);
    expect(r.length).toBeCloseTo(10);
    // left/right edges are 1 m either side of the centre line (z = ±1)
    expect(Math.abs(r.positions[2]!)).toBeCloseTo(1);
    expect(r.positions[0]).toBeCloseTo(0);
    // height follows the ground plus the lift
    expect(r.positions[1]).toBeCloseTo(0.5);
    expect(r.positions[3 * 4 + 1]).toBeCloseTo(1.5);
    expect(Array.from(r.side.slice(0, 2))).toEqual([-1, 1]);
  });

  it('keeps the width through a right angle (mitre)', () => {
    const r = buildRibbon(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      () => 0,
      { width: 2, maxSegment: 100 },
    );
    const corner = 1; // vertex index of the bend
    const lx = r.positions[corner * 6]!;
    const lz = r.positions[corner * 6 + 2]!;
    const rx = r.positions[corner * 6 + 3]!;
    const rz = r.positions[corner * 6 + 5]!;
    // the two edges straddle the corner point
    expect((lx + rx) / 2).toBeCloseTo(10);
    expect((lz + rz) / 2).toBeCloseTo(0);
    expect(Math.hypot(rx - lx, rz - lz)).toBeCloseTo(2 * Math.SQRT2, 1);
  });

  it('handles degenerate input', () => {
    const r = buildRibbon([[1, 1]], () => 0);
    expect(r.indices.length).toBe(0);
  });
});
