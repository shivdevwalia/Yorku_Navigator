/**
 * Pure logic of the black-frame watchdog (see `GraphicsGuard.tsx`): one row of canvas pixels (across
 * the middle of the view) is read back every couple of seconds; when it is pure black several times in
 * a row the 3D view is broken (a real scene is never pure black: the night sky, fog and lit windows all
 * have colour). One `readPixels` call per check keeps the async readback on the browser's fast path.
 */

/** Height of the sampled row, as a fraction of the canvas from the top. */
export const SAMPLE_ROW = 0.5;
/** Seconds between two readbacks. */
export const CHECK_EVERY_S = 2;
/** Consecutive all-black readbacks before the watchdog acts (~6 s). */
export const BLACK_STREAK = 3;
/** A channel at or below this (0–255) counts as black. */
export const BLACK_LEVEL = 2;

/** True if every RGBA pixel in `px` (4 bytes each) is black. */
export function allBlack(px: ArrayLike<number>): boolean {
  if (px.length < 4) return false;
  for (let o = 0; o + 3 < px.length; o += 4) {
    if (px[o]! > BLACK_LEVEL || px[o + 1]! > BLACK_LEVEL || px[o + 2]! > BLACK_LEVEL) return false;
  }
  return true;
}

/** WebGL row index (origin bottom-left) of the sampled row on a canvas `h` pixels tall. */
export function sampleRow(h: number): number {
  return Math.min(h - 1, Math.max(0, Math.floor((1 - SAMPLE_ROW) * h)));
}

export interface BlackStreak {
  count: number;
}

/** Feed one readback; returns true exactly when the streak reaches `BLACK_STREAK`. */
export function feedBlack(s: BlackStreak, black: boolean): boolean {
  s.count = black ? s.count + 1 : 0;
  return s.count === BLACK_STREAK;
}
