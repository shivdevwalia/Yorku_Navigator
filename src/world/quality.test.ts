import { describe, expect, it } from 'vitest';
import { initialQuality, parseQuality, shouldDowngrade } from './quality';

describe('quality', () => {
  it('parses ?quality=', () => {
    expect(parseQuality('low')).toBe('low');
    expect(parseQuality('high')).toBe('high');
    expect(parseQuality('ultra')).toBeNull();
    expect(parseQuality(null)).toBeNull();
  });

  it('the URL pins the quality, whatever the core count', () => {
    expect(initialQuality('?quality=high', 2)).toEqual({ quality: 'high', pinned: true });
    expect(initialQuality('?quality=low', 16)).toEqual({ quality: 'low', pinned: true });
  });

  it('starts Low on machines with few cores, High otherwise or when unknown', () => {
    expect(initialQuality('', 4)).toEqual({ quality: 'low', pinned: false });
    expect(initialQuality('', 8)).toEqual({ quality: 'high', pinned: false });
    expect(initialQuality('?debug', undefined)).toEqual({ quality: 'high', pinned: false });
  });

  it('downgrades on a slow median, ignoring a few hitches and short samples', () => {
    const smooth = Array.from({ length: 60 }, () => 1 / 60);
    const slow = Array.from({ length: 60 }, () => 1 / 30);
    const hitchy = [...smooth.slice(0, 55), 0.5, 0.5, 0.5, 0.5, 0.5];
    expect(shouldDowngrade(smooth)).toBe(false);
    expect(shouldDowngrade(slow)).toBe(true);
    expect(shouldDowngrade(hitchy)).toBe(false);
    expect(shouldDowngrade(slow.slice(0, 5))).toBe(false);
  });
});
