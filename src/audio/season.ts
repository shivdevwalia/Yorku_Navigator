/**
 * Tiny local season helper for the soundscape (isolated so it can be swapped for `src/world/season`).
 * `?season=winter|spring|summer|autumn` overrides the real date.
 */
export type SeasonName = 'winter' | 'spring' | 'summer' | 'autumn';

export function seasonFromMonth(month: number): SeasonName {
  // month: 0 = January. Toronto: snow is likely from December to March.
  if (month === 11 || month <= 2) return 'winter';
  if (month <= 4) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}

export function parseSeasonParam(search: string): SeasonName | null {
  try {
    const v = new URLSearchParams(search).get('season');
    return v === 'winter' || v === 'spring' || v === 'summer' || v === 'autumn' ? v : null;
  } catch {
    return null;
  }
}

export function currentSeason(date: Date): SeasonName {
  const forced = typeof window !== 'undefined' ? parseSeasonParam(window.location.search) : null;
  return forced ?? seasonFromMonth(date.getMonth());
}

/** Crickets are a warm-weather night sound (0..1). */
export function insectSeason(season: SeasonName, month: number): number {
  if (season === 'summer') return 1;
  if (season === 'autumn') return month === 9 ? 0.4 : 0; // early autumn only
  if (season === 'spring') return month === 4 ? 0.35 : 0;
  return 0;
}
