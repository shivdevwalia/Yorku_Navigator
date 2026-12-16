/** Pure timing for the intro: eased progress, title-card opacity, skip blend. */

export const INTRO_DURATION = 12; // seconds of flyover
export const SKIP_DURATION = 0.6; // seconds to glide to the player camera after a skip

export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export function smoothstep(u: number): number {
  const x = clamp01(u);
  return x * x * (3 - 2 * x);
}

/** Flight progress (0..1) after `elapsed` seconds: eases in and out so the hand-off is at rest. */
export function flightProgress(elapsed: number, duration = INTRO_DURATION): number {
  return smoothstep(elapsed / duration);
}

/** Title card opacity: fades in after a beat, holds, fades out well before the descent. */
export function titleOpacity(elapsed: number, duration = INTRO_DURATION): number {
  const fadeIn = clamp01((elapsed - 0.6) / 1.2);
  const fadeOut = 1 - clamp01((elapsed - (duration - 4.5)) / 1.5);
  return Math.min(fadeIn, fadeOut);
}

/** Skip glide progress (0..1) after `elapsed` seconds since the skip. */
export function skipProgress(elapsed: number, duration = SKIP_DURATION): number {
  return smoothstep(elapsed / duration);
}

/** Camera near plane for a given height above ground: tight at street level, looser high up. */
export function nearForAltitude(alt: number, near = 0.5, farNear = 6): number {
  return near + (farNear - near) * clamp01((alt - 40) / 260);
}
