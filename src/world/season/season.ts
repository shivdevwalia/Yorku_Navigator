/**
 * Seasons: pure logic. The season comes from the real date (meteorological seasons, northern
 * hemisphere) unless `?season=winter|spring|summer|fall` overrides it. `seasonLook` turns a season
 * into the numbers the shaders use (snow cover, foliage colour, grass tint, bare trees, snowfall).
 */
export type Season = 'winter' | 'spring' | 'summer' | 'fall';
export const SEASONS: readonly Season[] = ['winter', 'spring', 'summer', 'fall'];

export function parseSeason(v: unknown): Season | null {
  if (typeof v !== 'string') return null;
  const s = v.toLowerCase();
  if (s === 'autumn') return 'fall';
  return (SEASONS as readonly string[]).includes(s) ? (s as Season) : null;
}

/** Meteorological season of a date: Dec–Feb winter, Mar–May spring, Jun–Aug summer, Sep–Nov fall. */
export function seasonFromDate(date: Date): Season {
  const m = date.getMonth(); // 0 = January (local time)
  if (m === 11 || m <= 1) return 'winter';
  if (m <= 4) return 'spring';
  if (m <= 7) return 'summer';
  return 'fall';
}

/** `?season=` wins; otherwise the season of `date`. */
export function resolveSeason(search: string, date: Date): Season {
  return parseSeason(new URLSearchParams(search).get('season')) ?? seasonFromDate(date);
}

type RGB = readonly [number, number, number];

export interface SeasonLook {
  /** Snow cover on ground and roofs: 0 none … 1 full. */
  snow: number;
  /** Deciduous canopy: 1 full (solid), below 0.5 bare (trunk + branches only). */
  leaves: number;
  /** Multiplies the green foliage vertex colours (fall: orange / red). */
  foliage: RGB;
  /** 1 = recolour foliage by luminance (autumn hues) instead of multiplying. */
  foliageRecolor: number;
  /** Multiplies green ground (grass) colours. */
  grass: RGB;
  /** Falling snow particles: 0 none … 1 steady light snow. */
  snowfall: number;
  /** Cool/warm shift of the sun light colour (multiplier). */
  lightTint: RGB;
  /** How much the fog/sky horizon is pulled towards a pale grey-white haze (0..1). */
  haze: number;
}

export const SEASON_LOOKS: Record<Season, SeasonLook> = {
  winter: {
    snow: 1,
    leaves: 0,
    foliage: [1.05, 1.05, 1.1],
    foliageRecolor: 0,
    grass: [1, 1, 1],
    snowfall: 1,
    lightTint: [0.94, 0.98, 1.06],
    haze: 0.35,
  },
  spring: {
    snow: 0,
    leaves: 1,
    foliage: [1.08, 1.12, 0.95],
    foliageRecolor: 0,
    grass: [1.04, 1.1, 0.96],
    snowfall: 0,
    lightTint: [1, 1, 1],
    haze: 0.05,
  },
  summer: {
    snow: 0,
    leaves: 1,
    foliage: [1, 1, 1],
    foliageRecolor: 0,
    grass: [1, 1, 1],
    snowfall: 0,
    lightTint: [1.02, 1, 0.96],
    haze: 0,
  },
  fall: {
    snow: 0,
    leaves: 1,
    foliage: [2.0, 0.95, 0.3],
    foliageRecolor: 1,
    grass: [1.5, 0.88, 0.45],
    snowfall: 0,
    lightTint: [1.05, 0.98, 0.9],
    haze: 0.1,
  },
};

export function seasonLook(season: Season): SeasonLook {
  return SEASON_LOOKS[season];
}
