import { describe, expect, it } from 'vitest';
import { parseSeason, resolveSeason, seasonFromDate, seasonLook } from './season';

describe('season', () => {
  it('maps months to meteorological seasons', () => {
    const m = (i: number) => seasonFromDate(new Date(2026, i, 15));
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(m)).toEqual([
      'winter',
      'winter',
      'spring',
      'spring',
      'spring',
      'summer',
      'summer',
      'summer',
      'fall',
      'fall',
      'fall',
      'winter',
    ]);
  });
  it('parses overrides', () => {
    expect(parseSeason('Winter')).toBe('winter');
    expect(parseSeason('autumn')).toBe('fall');
    expect(parseSeason('monsoon')).toBeNull();
    expect(parseSeason(null)).toBeNull();
  });
  it('lets ?season override the date', () => {
    const dec = new Date(2026, 11, 15);
    expect(resolveSeason('', dec)).toBe('winter');
    expect(resolveSeason('?season=summer', dec)).toBe('summer');
    expect(resolveSeason('?season=bogus', dec)).toBe('winter');
  });
  it('only winter has snow, snowfall and bare trees', () => {
    expect(seasonLook('winter').snow).toBe(1);
    expect(seasonLook('winter').leaves).toBeLessThan(0.3);
    for (const s of ['spring', 'summer', 'fall'] as const) {
      expect(seasonLook(s).snow).toBe(0);
      expect(seasonLook(s).snowfall).toBe(0);
      expect(seasonLook(s).leaves).toBeGreaterThan(0.8);
    }
  });
  it('fall foliage is orange (red > green > blue)', () => {
    const [r, g, b] = seasonLook('fall').foliage;
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
});
