import { describe, expect, it } from 'vitest';
import { advanceStepClock, landingStrength, stepLoudness, stepRate } from './footsteps';
import { computeMix, crowdActivity, daylightFromAltitude } from './mix';
import type { MixInput } from './mix';
import { insectSeason, parseSeasonParam, seasonFromMonth } from './season';
import { SurfaceMap } from './surfaceMap';
import {
  SURFACES,
  STEP_BURSTS,
  applyWinter,
  surfaceForLanduse,
  surfaceForPathKind,
} from './surfaces';

describe('surface classification', () => {
  it('maps path kinds and land uses', () => {
    expect(surfaceForPathKind('footway')).toBe('paved');
    expect(surfaceForPathKind('plaza')).toBe('paved');
    expect(surfaceForPathKind('road')).toBe('asphalt');
    expect(surfaceForPathKind('crossing')).toBe('asphalt');
    expect(surfaceForPathKind('steps')).toBe('steps');
    expect(surfaceForPathKind('path')).toBe('gravel');
    expect(surfaceForLanduse('grass')).toBe('grass');
    expect(surfaceForLanduse('parking')).toBe('asphalt');
    expect(surfaceForLanduse('plaza')).toBe('paved');
    expect(surfaceForLanduse('unknown-thing')).toBe('grass');
  });

  it('puts grass and dirt paths under snow in winter only', () => {
    expect(applyWinter('grass', true)).toBe('snow');
    expect(applyWinter('gravel', true)).toBe('snow');
    expect(applyWinter('paved', true)).toBe('paved');
    expect(applyWinter('steps', true)).toBe('steps');
    expect(applyWinter('grass', false)).toBe('grass');
  });

  it('has a recipe for every surface', () => {
    for (const s of SURFACES) expect(STEP_BURSTS[s].length).toBeGreaterThan(0);
  });
});

describe('SurfaceMap', () => {
  const square = (x0: number, z0: number, x1: number, z1: number) => [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
  const map = new SurfaceMap({
    paths: [
      { kind: 'footway', pts: [0, 0, 20, 0], layer: 0 },
      { kind: 'road', pts: [0, 50, 100, 50], layer: 0 },
      { kind: 'steps', pts: [0, 0, 0, 0.0001], layer: -1 }, // tunnel: ignored
    ],
    landuse: [
      { id: 'a', kind: 'grass', outline: square(-50, -50, 150, 100), holes: [] },
      {
        id: 'b',
        kind: 'plaza',
        outline: square(60, -40, 140, 0),
        holes: [square(90, -30, 110, -10)],
      },
    ],
  });

  it('finds walkways, land use, holes and the default', () => {
    expect(map.surfaceAt(10, 0.5)).toBe('paved'); // on the footway
    expect(map.surfaceAt(50, 50)).toBe('asphalt'); // on the road
    expect(map.surfaceAt(10, 20)).toBe('grass'); // in the grass polygon
    expect(map.surfaceAt(70, -20)).toBe('paved'); // in the plaza polygon
    expect(map.surfaceAt(100, -20)).toBe('grass'); // plaza hole falls back to the grass under it
    expect(map.surfaceAt(500, 500)).toBe('grass'); // outside everything
  });

  it('measures distance to the nearest road', () => {
    expect(map.nearestRoadDistance(30, 40, 120)).toBeCloseTo(10, 5);
    expect(map.nearestRoadDistance(30, -400, 100)).toBe(100);
  });
});

describe('footsteps', () => {
  it('cadence rises with speed and is zero when idle', () => {
    expect(stepRate(0)).toBe(0);
    expect(stepRate(1.4)).toBeGreaterThan(1.5);
    expect(stepRate(1.4)).toBeLessThan(2.3);
    expect(stepRate(4)).toBeGreaterThan(stepRate(1.4));
    expect(stepRate(4)).toBeLessThan(3.6);
    expect(stepLoudness(4)).toBeGreaterThan(stepLoudness(1.4));
  });

  it('makes steps at the expected rate while walking, none idle or airborne', () => {
    const clock = { phase: 0.65 };
    let steps = 0;
    for (let i = 0; i < 600; i++) if (advanceStepClock(clock, 1 / 60, 1.4, true)) steps++;
    expect(steps).toBeGreaterThanOrEqual(17);
    expect(steps).toBeLessThanOrEqual(21); // 10 s × ~1.9/s
    let idle = 0;
    for (let i = 0; i < 120; i++) if (advanceStepClock(clock, 1 / 60, 0, true)) idle++;
    for (let i = 0; i < 120; i++) if (advanceStepClock(clock, 1 / 60, 4, false)) idle++;
    expect(idle).toBe(0);
  });

  it('landing thud strength is bounded', () => {
    expect(landingStrength(0.1)).toBe(0.35);
    expect(landingStrength(2)).toBe(1);
  });
});

describe('ambient mix', () => {
  const base: MixInput = {
    daylight: 1,
    season: 'summer',
    insects: 1,
    hour: 13,
    weekday: true,
    roadDist: 200,
    crowdDist: Infinity,
  };

  it('traffic is louder near roads; crowd only near busy spots in busy hours', () => {
    expect(computeMix({ ...base, roadDist: 5 }).traffic).toBeGreaterThan(
      computeMix({ ...base, roadDist: 150 }).traffic * 3,
    );
    expect(computeMix({ ...base, crowdDist: 10 }).crowd).toBeGreaterThan(0.8);
    expect(computeMix({ ...base, crowdDist: 300 }).crowd).toBe(0);
    expect(computeMix({ ...base, crowdDist: 10, hour: 3 }).crowd).toBeLessThan(0.1);
    expect(crowdActivity(13, false)).toBeLessThan(crowdActivity(13, true));
  });

  it('birds by day (fewer in winter), crickets on summer nights only', () => {
    const night = { ...base, daylight: 0, hour: 23 };
    expect(computeMix(base).birds).toBe(1);
    expect(computeMix({ ...base, season: 'winter' }).birds).toBeLessThan(0.2);
    expect(computeMix(night).birds).toBe(0);
    expect(computeMix(base).crickets).toBe(0);
    expect(computeMix(night).crickets).toBe(1);
    expect(computeMix({ ...night, season: 'winter', insects: 0 }).crickets).toBe(0);
  });

  it('daylight follows sun altitude', () => {
    expect(daylightFromAltitude(-0.5)).toBe(0);
    expect(daylightFromAltitude(0.6)).toBe(1);
    const mid = daylightFromAltitude(0.03);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});

describe('season helper', () => {
  it('derives seasons from the month', () => {
    expect(seasonFromMonth(11)).toBe('winter');
    expect(seasonFromMonth(0)).toBe('winter');
    expect(seasonFromMonth(6)).toBe('summer');
    expect(seasonFromMonth(9)).toBe('autumn');
    expect(parseSeasonParam('?season=winter')).toBe('winter');
    expect(parseSeasonParam('?season=bogus')).toBeNull();
    expect(insectSeason('summer', 6)).toBe(1);
    expect(insectSeason('winter', 0)).toBe(0);
  });
});
