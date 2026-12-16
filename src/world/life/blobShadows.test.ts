import { describe, expect, it } from 'vitest';
import {
  blobAlpha,
  blobTextureData,
  SHADOW_MAX_OPACITY,
  ShadowList,
  shadowOpacity,
  shadowSlots,
} from './blobShadows';

describe('blob shadow fade', () => {
  it('full strength by day, gone at night, monotonic through dusk', () => {
    expect(shadowOpacity(0)).toBeCloseTo(SHADOW_MAX_OPACITY, 6);
    expect(shadowOpacity(1)).toBe(0);
    expect(shadowOpacity(2)).toBe(0);
    expect(shadowOpacity(-1)).toBeCloseTo(SHADOW_MAX_OPACITY, 6);
    let prev = Infinity;
    for (let g = 0; g <= 1.0001; g += 0.1) {
      const o = shadowOpacity(g);
      expect(o).toBeLessThanOrEqual(prev);
      prev = o;
    }
  });
});

describe('blob gradient', () => {
  it('is opaque in the middle, transparent at and beyond the edge', () => {
    expect(blobAlpha(0)).toBe(1);
    expect(blobAlpha(1)).toBe(0);
    expect(blobAlpha(1.5)).toBe(0);
    expect(blobAlpha(0.3)).toBeGreaterThan(blobAlpha(0.7));
  });
  it('texture data is symmetric with transparent corners', () => {
    const size = 16;
    const d = blobTextureData(size);
    expect(d.length).toBe(size * size * 4);
    const a = (x: number, y: number) => d[(y * size + x) * 4 + 3]!;
    expect(a(0, 0)).toBe(0);
    expect(a(size - 1, size - 1)).toBe(0);
    expect(a(7, 7)).toBeGreaterThan(200);
    expect(a(3, 8)).toBe(a(12, 8)); // mirrored about the centre
  });
});

describe('ShadowList', () => {
  it('writes a flat yawed, scaled quad at the given position', () => {
    const l = new ShadowList(3);
    l.set(1, 5, 2, -7, Math.PI / 2, 3, 10); // yaw 90°: local +z points to +x
    const m = Array.from(l.arr.subarray(16, 32));
    // local x axis (width 3) → -z world; local z axis (length 10) → +x world
    expect(m[0]).toBeCloseTo(0, 6);
    expect(m[2]).toBeCloseTo(-3, 6);
    expect(m[8]).toBeCloseTo(10, 6);
    expect(m[10]).toBeCloseTo(0, 6);
    expect(m[5]).toBe(1);
    expect(m.slice(12)).toEqual([5, 2, -7, 1]);
  });
  it('hidden slots have zero extent so they draw nothing', () => {
    const l = new ShadowList(2);
    l.set(0, 1, 1, 1, 0.3, 2, 2);
    l.hide(0);
    const m = l.arr.subarray(0, 16);
    expect(Array.from(m.subarray(0, 12)).every((v) => v === 0)).toBe(true);
    expect(m[15]).toBe(1);
    // A fresh list starts hidden.
    expect(l.arr[16 + 12]).toBe(0);
  });
  it('hideRange clears only the range', () => {
    const l = new ShadowList(4);
    for (let i = 0; i < 4; i++) l.set(i, i, 0, 0, 0, 1, 1);
    l.hideRange(1, 3);
    expect(l.arr[0 * 16]).toBe(1);
    expect(l.arr[1 * 16]).toBe(0);
    expect(l.arr[2 * 16]).toBe(0);
    expect(l.arr[3 * 16]).toBe(1);
  });
  it('slots are contiguous: pedestrians, buses, cars', () => {
    expect(shadowSlots(110, 3, 8)).toEqual({ busBase: 110, carBase: 113, total: 121 });
  });
});
