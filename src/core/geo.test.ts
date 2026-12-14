import { describe, expect, it } from 'vitest';
import { CAMPUS_BBOX, ORIGIN, distanceMeters, latLonToLocal, localToLatLon } from './geo';

describe('geo projection', () => {
  it('maps the origin to (0, 0)', () => {
    const { x, z } = latLonToLocal(ORIGIN.lat, ORIGIN.lon);
    expect(x).toBeCloseTo(0, 9);
    expect(z).toBeCloseTo(0, 9);
  });

  it('maps (0, 0) back to the origin', () => {
    const { lat, lon } = localToLatLon(0, 0);
    expect(lat).toBeCloseTo(ORIGIN.lat, 12);
    expect(lon).toBeCloseTo(ORIGIN.lon, 12);
  });

  it('round-trips lat/lon across the campus to under 1 cm', () => {
    const { minLat, maxLat, minLon, maxLon } = CAMPUS_BBOX;
    for (let i = 0; i <= 10; i++) {
      for (let j = 0; j <= 10; j++) {
        const lat = minLat + ((maxLat - minLat) * i) / 10;
        const lon = minLon + ((maxLon - minLon) * j) / 10;
        const { x, z } = latLonToLocal(lat, lon);
        const back = localToLatLon(x, z);
        const again = latLonToLocal(back.lat, back.lon);
        expect(Math.hypot(again.x - x, again.z - z)).toBeLessThan(0.01);
        expect(distanceMeters(lat, lon, back.lat, back.lon)).toBeLessThan(0.01);
      }
    }
  });

  it('round-trips local metres to under 1 cm', () => {
    for (const [x, z] of [
      [0, 0],
      [1000, -1000],
      [-1234.567, 890.123],
      [5.5, -7.25],
    ] as const) {
      const { lat, lon } = localToLatLon(x, z);
      const back = latLonToLocal(lat, lon);
      expect(Math.hypot(back.x - x, back.z - z)).toBeLessThan(0.01);
    }
  });

  it('puts a point ~1 km north at z ≈ -1000 (north is -z)', () => {
    // 1 km of latitude ≈ 1000 / 111_000 degrees near 43.77°N (~111.2 km/deg here).
    const dLat = 1000 / 111_200;
    const { x, z } = latLonToLocal(ORIGIN.lat + dLat, ORIGIN.lon);
    expect(z).toBeLessThan(0);
    expect(Math.abs(z + 1000) / 1000).toBeLessThan(0.005);
    expect(x).toBeCloseTo(0, 6);
  });

  it('puts a point ~1 km east at x ≈ +1000', () => {
    // 1 km of longitude ≈ 1000 / (111_320 · cos φ) degrees.
    const dLon = 1000 / (111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180));
    const { x, z } = latLonToLocal(ORIGIN.lat, ORIGIN.lon + dLon);
    expect(x).toBeGreaterThan(0);
    expect(Math.abs(x - 1000) / 1000).toBeLessThan(0.005);
    expect(z).toBeCloseTo(0, 6);
  });

  it('increasing latitude decreases z; increasing longitude increases x', () => {
    const base = latLonToLocal(ORIGIN.lat, ORIGIN.lon);
    expect(latLonToLocal(ORIGIN.lat + 0.001, ORIGIN.lon).z).toBeLessThan(base.z);
    expect(latLonToLocal(ORIGIN.lat, ORIGIN.lon + 0.001).x).toBeGreaterThan(base.x);
  });

  it('computes distances in metres', () => {
    const north = latLonToLocal(ORIGIN.lat + 0.009, ORIGIN.lon);
    expect(distanceMeters(ORIGIN.lat, ORIGIN.lon, ORIGIN.lat + 0.009, ORIGIN.lon)).toBeCloseTo(
      Math.abs(north.z),
      6,
    );
    expect(distanceMeters(ORIGIN.lat, ORIGIN.lon, ORIGIN.lat, ORIGIN.lon)).toBe(0);
  });
});
