import { describe, expect, it } from 'vitest';
import { isTap } from './outsideTap';

describe('isTap', () => {
  it('accepts a short, still press', () => {
    expect(isTap({ x: 10, y: 10, t: 0 }, { x: 14, y: 12, t: 120 })).toBe(true);
  });
  it('rejects a drag (looking around) and a long press', () => {
    expect(isTap({ x: 10, y: 10, t: 0 }, { x: 60, y: 10, t: 120 })).toBe(false);
    expect(isTap({ x: 10, y: 10, t: 0 }, { x: 10, y: 10, t: 900 })).toBe(false);
  });
});
