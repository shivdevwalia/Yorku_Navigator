import { describe, expect, it } from 'vitest';
import { minimapRouteFrom } from './useMinimapRoute';

const full = [
  [0, 0],
  [10, 0],
  [10, 20],
] as const;
const remaining = [
  [10, 0],
  [10, 20],
] as const;
const dest = { centroid: { x: 99, z: 99 } };

describe('minimapRouteFrom', () => {
  it('draws nothing without a destination, when idle, or after arriving', () => {
    expect(
      minimapRouteFrom({ status: 'idle', route: null, destination: null, remaining: undefined }),
    ).toEqual({
      route: undefined,
      destination: undefined,
    });
    for (const status of ['idle', 'arrived']) {
      const r = minimapRouteFrom({
        status,
        route: { polyline: full },
        destination: dest,
        remaining,
      });
      expect(r.route).toBeUndefined();
      expect(r.destination).toBeUndefined();
    }
  });

  it('draws the whole route and the entrance before walking starts', () => {
    const r = minimapRouteFrom({
      status: 'navigating',
      route: { polyline: full },
      destination: dest,
      remaining: undefined,
    });
    expect(r.route).toBe(full);
    expect(r.destination).toEqual({ x: 10, z: 20 });
  });

  it('draws only the remaining part while navigating', () => {
    const r = minimapRouteFrom({
      status: 'navigating',
      route: { polyline: full },
      destination: dest,
      remaining,
    });
    expect(r.route).toBe(remaining);
    expect(r.destination).toEqual({ x: 10, z: 20 });
  });

  it('falls back to the building centroid when there is no route', () => {
    const r = minimapRouteFrom({
      status: 'no-route',
      route: null,
      destination: dest,
      remaining: undefined,
    });
    expect(r.route).toBeUndefined();
    expect(r.destination).toEqual({ x: 99, z: 99 });
  });
});
