import { describe, expect, it } from 'vitest';
import { DAY, MIN_LIGHT_ELEVATION, skyLighting, solarPosition, sunDirection } from './sun';

const deg = (r: number) => (r * 180) / Math.PI;
const rad60 = () => (60 * Math.PI) / 180;

describe('solarPosition (Keele campus)', () => {
  it('summer solstice solar noon: sun due south at about 69.7° altitude', () => {
    // 2025-06-21: solar noon at lon -79.5 is about 17:20 UTC (13:20 EDT).
    const p = solarPosition(new Date('2025-06-21T17:20:00Z'));
    expect(deg(p.altitude)).toBeGreaterThan(69);
    expect(deg(p.altitude)).toBeLessThan(70.3);
    expect(Math.abs(deg(p.azimuth) - 180)).toBeLessThan(5);
  });

  it('winter solstice solar noon: low sun at about 22.8° altitude', () => {
    const p = solarPosition(new Date('2025-12-21T17:10:00Z'));
    expect(deg(p.altitude)).toBeGreaterThan(22);
    expect(deg(p.altitude)).toBeLessThan(23.5);
  });

  it('is east in the morning, west in the evening, below the horizon at night', () => {
    const morning = solarPosition(new Date('2025-09-22T12:00:00Z')); // 08:00 EDT
    expect(deg(morning.azimuth)).toBeGreaterThan(60);
    expect(deg(morning.azimuth)).toBeLessThan(120);
    expect(morning.altitude).toBeGreaterThan(0);
    const evening = solarPosition(new Date('2025-09-22T22:00:00Z')); // 18:00 EDT
    expect(deg(evening.azimuth)).toBeGreaterThan(240);
    expect(deg(evening.azimuth)).toBeLessThan(300);
    const midnight = solarPosition(new Date('2025-09-23T04:00:00Z')); // 00:00 EDT
    expect(midnight.altitude).toBeLessThan(0);
  });

  it('sunDirection is a unit vector with north = −z and east = +x', () => {
    const d = sunDirection({ azimuth: Math.PI / 2, altitude: 0 }); // due east on the horizon
    expect(d.x).toBeCloseTo(1, 9);
    expect(d.z).toBeCloseTo(0, 9);
    const s = sunDirection({ azimuth: Math.PI, altitude: Math.PI / 4 }); // due south, 45° up
    expect(s.z).toBeGreaterThan(0.7);
    expect(Math.hypot(s.x, s.y, s.z)).toBeCloseTo(1, 9);
  });
});

describe('skyLighting', () => {
  it('is bright by day and never pitch dark at night', () => {
    const day = skyLighting((60 * Math.PI) / 180);
    const night = skyLighting((-40 * Math.PI) / 180);
    expect(day.day).toBeCloseTo(1, 2);
    expect(night.day).toBeCloseTo(0, 2);
    expect(day.lightIntensity).toBeGreaterThan(night.lightIntensity);
    expect(night.lightIntensity).toBeGreaterThan(0.3);
    expect(night.hemiIntensity).toBeGreaterThan(0.3);
    // Moonlit blue: blue channel dominates.
    expect(night.lightColor[2]).toBeGreaterThan(night.lightColor[0]);
  });

  it('has a bright blue hour and lit windows at dusk and night, none by day', () => {
    const rad = (d: number) => (d * Math.PI) / 180;
    const blue = skyLighting(rad(-5));
    const night = skyLighting(rad(-40));
    const day = skyLighting(rad(50));
    expect(day.windowGlow).toBe(0);
    expect(blue.windowGlow).toBeGreaterThan(0.8);
    expect(night.windowGlow).toBe(1);
    // Blue hour sky is blue, and clearly brighter than the deep night sky.
    expect(blue.skyZenith[2]).toBeGreaterThan(blue.skyZenith[0]);
    expect(blue.skyZenith[2]).toBeGreaterThan(night.skyZenith[2]);
    // Ambient light never drops far below the daytime level.
    expect(night.hemiIntensity).toBeGreaterThan(0.9 * day.hemiIntensity);
  });

  it('applies look tuning: palette overrides and intensity scales', () => {
    const plain = skyLighting(rad60());
    const tuned = skyLighting(rad60(), {
      sunScale: 2,
      hemiScale: 0.5,
      palettes: {
        day: { ...DAY, zenith: [1, 0, 0] },
      },
    });
    expect(tuned.lightIntensity).toBeCloseTo(plain.lightIntensity * 2, 9);
    expect(tuned.hemiIntensity).toBeCloseTo(plain.hemiIntensity * 0.5, 9);
    expect(tuned.skyZenith[0]).toBeGreaterThan(0.9);
  });

  it('clamps the shadow light elevation', () => {
    for (const d of [-90, -10, 0, 3, 10, 40, 80]) {
      const s = skyLighting((d * Math.PI) / 180);
      expect(s.lightElevation).toBeGreaterThanOrEqual(MIN_LIGHT_ELEVATION - 1e-12);
    }
  });
});
