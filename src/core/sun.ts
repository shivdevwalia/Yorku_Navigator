/**
 * Solar position and sky/lighting presets. Pure maths, no Three.js.
 *
 * Solar position follows the low-precision NOAA / Meeus algorithm (good to about 0.1°), which is far
 * more than a game sun needs. Directions use the shared local frame: x = east, y = up, z = south.
 */
import { ORIGIN } from './geo';

const RAD = Math.PI / 180;

export interface SunPosition {
  /** Radians clockwise from north (0 = north, π/2 = east, π = south). */
  azimuth: number;
  /** Radians above the horizon (negative at night). */
  altitude: number;
}

/** Julian day number for a JS Date (UTC). */
function julianDay(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5;
}

export function solarPosition(
  date: Date,
  lat: number = ORIGIN.lat,
  lon: number = ORIGIN.lon,
): SunPosition {
  const n = julianDay(date) - 2451545.0; // days since J2000.0
  const meanLon = (280.46 + 0.9856474 * n) % 360;
  const meanAnomaly = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const eclipticLon =
    (meanLon + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;
  // Right ascension and declination.
  const ra = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLon), Math.cos(eclipticLon));
  const dec = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLon));
  // Greenwich mean sidereal time (degrees), then local hour angle.
  const gmst = (280.46061837 + 360.98564736629 * n) % 360;
  const hourAngle = (gmst + lon) * RAD - ra;
  const phi = lat * RAD;
  const sinAlt =
    Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hourAngle);
  const altitude = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  // Azimuth measured from north, clockwise.
  const azimuth = Math.atan2(
    -Math.cos(dec) * Math.sin(hourAngle),
    Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.sin(phi) * Math.cos(hourAngle),
  );
  return { azimuth: ((azimuth % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), altitude };
}

/** Unit vector pointing from the ground towards the sun, in the local frame (north is −z). */
export function sunDirection(pos: SunPosition): { x: number; y: number; z: number } {
  const c = Math.cos(pos.altitude);
  return { x: Math.sin(pos.azimuth) * c, y: Math.sin(pos.altitude), z: -Math.cos(pos.azimuth) * c };
}

// ---------------------------------------------------------------------------------------------
// Lighting presets driven by the sun's altitude
// ---------------------------------------------------------------------------------------------

export type RGB = readonly [number, number, number];

export interface SkyLighting {
  /** 0 = night, 1 = full day. */
  day: number;
  /** Colour of the directional light (sun by day, moon at night). */
  lightColor: RGB;
  lightIntensity: number;
  hemiSky: RGB;
  hemiGround: RGB;
  hemiIntensity: number;
  skyZenith: RGB;
  skyHorizon: RGB;
  /** Fog matches the horizon colour so distant things fade into the sky. */
  fogColor: RGB;
  /** Elevation (radians) of the shadow-casting light. Never below `MIN_LIGHT_ELEVATION`. */
  lightElevation: number;
  /** 0 by day … 1 at dusk and night: how strongly lit windows should glow. */
  windowGlow: number;
}

/** Shadows would be absurdly long (and the light almost horizontal) below this elevation. */
export const MIN_LIGHT_ELEVATION = 14 * RAD;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const hex = (h: number): RGB => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

export type PaletteKey = 'light' | 'hemiSky' | 'hemiGround' | 'zenith' | 'horizon';
export type Palette = Record<PaletteKey, RGB>;
export type PaletteName = 'night' | 'blue' | 'dawn' | 'day';

/** Per-look overrides of the sky and light settings (see `StylePreset.lighting`). */
export interface SkyTuning {
  /** Replace whole palettes, e.g. a warmer `day`. */
  palettes?: Partial<Record<PaletteName, Palette>>;
  /** Multiplies the directional light intensity. */
  sunScale?: number;
  /** Multiplies the hemisphere (ambient) light intensity. */
  hemiScale?: number;
  /** Lowest elevation (radians) of the shadow-casting light; higher means shorter, friendlier shadows. */
  minElevation?: number;
}

export const NIGHT: Palette = {
  light: hex(0x8fa4e6),
  hemiSky: hex(0x5a6fa8),
  hemiGround: hex(0x343e5c),
  zenith: hex(0x121c4a),
  horizon: hex(0x2c3b6a),
};
/** Blue hour: the sun is a few degrees below the horizon; the sky is a rich, fairly bright blue. */
export const BLUE: Palette = {
  light: hex(0xa7b6ff),
  hemiSky: hex(0x8195d4),
  hemiGround: hex(0x55536e),
  zenith: hex(0x26398a),
  horizon: hex(0xc58fa8),
};
export const DAWN: Palette = {
  light: hex(0xffa464),
  hemiSky: hex(0xf2b9a0),
  hemiGround: hex(0x6a6a58),
  zenith: hex(0x5d86c4),
  horizon: hex(0xf5a97c),
};
export const DAY: Palette = {
  light: hex(0xfff1d6),
  hemiSky: hex(0xcfe8ff),
  hemiGround: hex(0x8aa468),
  zenith: hex(0x3f86d6),
  horizon: hex(0xbfdcf2),
};

/** Sky, fog and light settings for a sun altitude in radians. Never fully dark. */
export function skyLighting(altitude: number, tuning: SkyTuning = {}): SkyLighting {
  const deg = altitude / RAD;
  const day = smoothstep(-6, 12, deg); // 0 night … 1 day
  const twilight = smoothstep(-16, -4, deg); // 0 deep night … 1 blue hour
  const dawn = Math.max(0, 1 - Math.abs(deg - 2) / 9); // warm band around the horizon
  const high = smoothstep(4, 35, deg); // 0 low sun … 1 high sun
  const P = {
    night: tuning.palettes?.night ?? NIGHT,
    blue: tuning.palettes?.blue ?? BLUE,
    dawn: tuning.palettes?.dawn ?? DAWN,
    day: tuning.palettes?.day ?? DAY,
  };

  const pick = (k: PaletteKey): RGB => {
    const dark = mix(P.night[k], P.blue[k], twilight);
    const daylight = mix(P.dawn[k], P.day[k], high);
    const withDawn = mix(daylight, P.dawn[k], dawn * 0.65);
    return mix(dark, withDawn, day);
  };

  const horizon = pick('horizon');
  return {
    day,
    lightColor: pick('light'),
    lightIntensity: (0.9 + 1.5 * day * (0.55 + 0.45 * high)) * (tuning.sunScale ?? 1),
    hemiSky: pick('hemiSky'),
    hemiGround: pick('hemiGround'),
    hemiIntensity: 1.05 * (tuning.hemiScale ?? 1),
    skyZenith: pick('zenith'),
    skyHorizon: horizon,
    fogColor: horizon,
    lightElevation: Math.max(
      tuning.minElevation ?? MIN_LIGHT_ELEVATION,
      MIN_LIGHT_ELEVATION,
      day > 0.02 ? altitude : 50 * RAD,
    ),
    windowGlow: 1 - smoothstep(-2, 8, deg),
  };
}
