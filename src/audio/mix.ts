/** Ambient mix weights (0..1 per layer) from position and time (pure). */
import type { Season } from '../world/season/season';

export interface MixInput {
  /** 0 at night … 1 in full daylight. */
  daylight: number;
  season: Season;
  /** 0..1, see `insectSeason`. */
  insects: number;
  /** Local hour 0..24 (fractional). */
  hour: number;
  weekday: boolean;
  /** Distance to the nearest road (m). */
  roadDist: number;
  /** Distance to the nearest busy central spot (m); Infinity if none. */
  crowdDist: number;
}

export interface Mix {
  wind: number;
  traffic: number;
  birds: number;
  crowd: number;
  crickets: number;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Sun altitude (radians) → daylight 0..1: dark below −4°, full above 10°. */
export function daylightFromAltitude(altitude: number): number {
  return smoothstep(-4, 10, (altitude * 180) / Math.PI);
}

/** How busy campus is with people at this time (0..1). */
export function crowdActivity(hour: number, weekday: boolean): number {
  const day = smoothstep(7.5, 10, hour) * (1 - smoothstep(17, 21, hour));
  const level = 0.04 + 0.96 * day;
  return weekday ? level : level * 0.3;
}

/** Traffic volume by time of day (quieter overnight): 0.3 … 1. */
export function trafficActivity(hour: number): number {
  return 0.3 + 0.7 * smoothstep(5, 8, hour) * (1 - smoothstep(22, 24, hour) * 0.6);
}

export function computeMix(i: MixInput): Mix {
  const winter = i.season === 'winter';
  const birdSeason = winter ? 0.12 : i.season === 'fall' ? 0.6 : 1;
  const crowdNear = 1 - smoothstep(25, 90, i.crowdDist);
  const roadNear = 1 - smoothstep(8, 110, i.roadDist);
  return {
    wind: Math.min(1, (winter ? 0.5 : 0.32) * (0.75 + 0.25 * i.daylight)),
    traffic: Math.min(1, (0.1 + 0.9 * roadNear) * trafficActivity(i.hour)),
    birds: i.daylight * birdSeason,
    crowd: crowdNear * crowdActivity(i.hour, i.weekday),
    crickets: (1 - smoothstep(0.1, 0.5, i.daylight)) * i.insects,
  };
}

/** Crickets are a warm-weather night sound (0..1). `month` is 0-based. */
export function insectSeason(season: Season, month: number): number {
  if (season === 'summer') return 1;
  if (season === 'fall') return month === 8 ? 0.6 : month === 9 ? 0.4 : 0; // early fall only
  if (season === 'spring') return month === 4 ? 0.35 : 0;
  return 0;
}
