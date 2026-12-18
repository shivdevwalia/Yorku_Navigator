import { describe, expect, it } from 'vitest';
import { BASE_HALF, RUN_THRESHOLD, clampStickOrigin } from './touchMath';

describe('clampStickOrigin', () => {
  it('keeps a thumb at the very edge fully on screen', () => {
    expect(clampStickOrigin(3, 400, 390, 844)).toEqual({ x: BASE_HALF, y: 400 });
    expect(clampStickOrigin(200, 840, 390, 844)).toEqual({ x: 200, y: 844 - BASE_HALF });
  });
  it('leaves a comfortable position alone', () => {
    expect(clampStickOrigin(120, 600, 390, 844)).toEqual({ x: 120, y: 600 });
  });
  it('runs from a modest push', () => {
    expect(RUN_THRESHOLD).toBeLessThanOrEqual(0.6);
  });
});
