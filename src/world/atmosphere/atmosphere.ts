/**
 * Colour curves layered on top of `skyLighting` (src/core/sun.ts): golden-hour warmth, seasonal
 * haze and tint, fog distances and post-processing strengths, all as pure functions of the sun
 * altitude. No three.js here so it stays testable.
 */
import type { RGB, SkyLighting } from '../../core/sun';
import type { SeasonLook } from '../season/season';

const RAD = Math.PI / 180;
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const mul = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

/** Warm colour the sun light is pushed towards at golden hour. */
export const GOLDEN: RGB = [1.0, 0.72, 0.42];
/**
 * How much darker the moon light and the sky (hemisphere) light get at full night. Night must read as
 * night, not dusk (QA WORLD-08), while the ground and buildings stay readable; lit windows, lamps and
 * their bloom are emissive, so they stand out more as the rest dims.
 */
export const NIGHT_DIM = { light: 0.45, hemi: 0.4 } as const;

/** Pale haze colour of a snowy winter day. */
export const WINTER_HAZE: RGB = [0.86, 0.9, 0.95];

/** 0 outside golden hour, rising to 1 around 7° sun altitude (roughly 2°…20°). */
export function goldenHour(altitude: number): number {
  const deg = altitude / RAD;
  return smoothstep(1, 7, deg) * (1 - smoothstep(9, 22, deg));
}

export interface Atmosphere {
  lightColor: RGB;
  lightIntensity: number;
  hemiIntensity: number;
  fogColor: RGB;
  /** Fog distances (m) for the ground view. */
  fogNear: number;
  fogFar: number;
  /** Vignette darkness 0…1 and bloom strength; both fade in as the light drops. */
  vignette: number;
  bloom: number;
}

/**
 * Final light/fog values for a sun altitude, a base `skyLighting` result and the season.
 * Golden hour warms and slightly strengthens the sun; night/dusk bring the fog in close and ask
 * for bloom (so lit windows and lamps glow); snow adds a pale haze and cool tint.
 */
export function atmosphere(altitude: number, base: SkyLighting, look: SeasonLook): Atmosphere {
  const golden = goldenHour(altitude);
  let lightColor = mix(base.lightColor, GOLDEN, golden * 0.55);
  lightColor = mul(lightColor, mix([1, 1, 1], look.lightTint, base.day));
  const fogColor = mix(base.fogColor, WINTER_HAZE, look.haze * base.day);
  const night = 1 - base.day;
  // Full dimming only once the sun is well below the horizon (deep night), easing in through dusk.
  const deep = smoothstep(0.35, 1, night);
  const fogNear = 220 - 120 * night - 40 * look.haze;
  const fogFar = 1000 - 450 * night - 350 * look.haze;
  return {
    lightColor,
    lightIntensity: base.lightIntensity * (1 + 0.12 * golden) * (1 - NIGHT_DIM.light * deep),
    hemiIntensity: base.hemiIntensity * (1 - NIGHT_DIM.hemi * deep),
    fogColor,
    fogNear,
    fogFar,
    vignette: 0.18 + 0.2 * night,
    bloom: base.windowGlow,
  };
}
