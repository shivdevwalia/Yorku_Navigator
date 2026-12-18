import { describe, expect, it } from 'vitest';
import { skyLighting } from '../../core/sun';
import { STYLE } from '../style/style';
import { seasonLook } from '../season/season';
import { atmosphere, goldenHour } from './atmosphere';

const RAD = Math.PI / 180;
const at = (deg: number, season: 'summer' | 'winter' = 'summer') =>
  atmosphere(deg * RAD, skyLighting(deg * RAD, STYLE.lighting), seasonLook(season));

describe('atmosphere', () => {
  it('golden hour peaks around 7 degrees and vanishes at night and noon', () => {
    expect(goldenHour(-10 * RAD)).toBe(0);
    expect(goldenHour(50 * RAD)).toBe(0);
    expect(goldenHour(7 * RAD)).toBeGreaterThan(0.95);
    expect(goldenHour(7 * RAD)).toBeGreaterThan(goldenHour(2 * RAD));
  });
  it('warms the sun at golden hour (red/blue ratio rises)', () => {
    const noon = at(50).lightColor;
    const gold = at(7).lightColor;
    expect(gold[0] / gold[2]).toBeGreaterThan(noon[0] / noon[2]);
  });
  it('asks for bloom and a stronger vignette at night, none by day', () => {
    expect(at(60).bloom).toBeLessThan(0.05);
    expect(at(-20).bloom).toBeGreaterThan(0.9);
    expect(at(-20).vignette).toBeGreaterThan(at(60).vignette);
  });
  it('night is clearly darker than dusk and day, but not black', () => {
    const lum = (deg: number) => at(deg).lightIntensity + at(deg).hemiIntensity;
    expect(lum(-20)).toBeLessThan(lum(-3));
    expect(lum(-20)).toBeLessThan(lum(40) * 0.5);
    expect(at(-20).hemiIntensity).toBeGreaterThan(0.4);
    expect(at(-20).lightIntensity).toBeGreaterThan(0.3);
  });
  it('brings the fog in at night and in snowy haze', () => {
    expect(at(-20).fogFar).toBeLessThan(at(60).fogFar);
    expect(at(60, 'winter').fogFar).toBeLessThan(at(60, 'summer').fogFar);
  });
  it('keeps all colours finite and non-negative', () => {
    for (let d = -30; d <= 70; d += 5) {
      for (const c of [at(d).lightColor, at(d).fogColor]) {
        c.forEach((v) => {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
        });
      }
    }
  });
});
