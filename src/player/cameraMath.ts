/** Pure camera-orbit maths and tunables for the follow camera. */

export const CAMERA_DEFAULT_DISTANCE = 8; // metres from the pivot (≈ 6.5 m back, 4.5 m up at the default pitch)
export const CAMERA_DEFAULT_PITCH = 0.6; // radians above the horizon
export const CAMERA_MIN_DISTANCE = 2.5;
export const CAMERA_MAX_DISTANCE = 24;
export const CAMERA_MIN_PITCH = 0.05;
export const CAMERA_MAX_PITCH = 1.4;
/** Height above the player's feet that the camera looks at. */
export const CAMERA_PIVOT_HEIGHT = 1.5;
/** Keep this far from an obstruction, and never closer than this to the pivot. */
export const CAMERA_OBSTRUCTION_MARGIN = 0.35;
export const CAMERA_MIN_PULL_IN = 1.2;
/** Keep the camera above the ground by at least this. */
export const CAMERA_GROUND_CLEARANCE = 0.6;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Offset of the camera from its pivot for the given orbit angles. yaw 0 puts the camera south
 * (+z) of the pivot, so it looks north (−z).
 */
export function orbitOffset(yaw: number, pitch: number, distance: number) {
  const cp = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cp * distance,
    y: Math.sin(pitch) * distance,
    z: Math.cos(yaw) * cp * distance,
  };
}

/** Distance the camera may use given an obstruction hit distance (or null for none). */
export function limitDistance(desired: number, hit: number | null): number {
  if (hit === null) return desired;
  return clamp(hit - CAMERA_OBSTRUCTION_MARGIN, Math.min(CAMERA_MIN_PULL_IN, desired), desired);
}

/** Extra pitch (radians) the camera may add to see over walls, roofs, awnings and tree canopies. */
export const CAMERA_LIFT_STEPS: readonly number[] = [0, 0.2, 0.4, 0.6, 0.85];
/** The camera never lifts above this pitch. */
export const CAMERA_MAX_LIFT_PITCH = 1.35;
/** A view at least this far back (or the wanted distance, if closer) needs no lift. */
export const CAMERA_COMFORT_DISTANCE = 4.5;
/** Closer than this the character fades out so it never fills the screen. */
export const CAMERA_FADE_NEAR = 1.4;
export const CAMERA_FADE_FAR = 2.6;

/**
 * Choose how far to lift the camera above the player's chosen pitch. `allowedAt(pitch)` returns
 * how far back the camera may sit at that pitch (obstructions accounted for). The first lift that
 * gives a comfortable view wins; if none does, the one that lets the camera sit farthest back
 * (smallest lift on ties).
 */
export function chooseCameraLift(
  basePitch: number,
  wanted: number,
  allowedAt: (pitch: number) => number,
): { lift: number; distance: number } {
  const good = Math.min(wanted, CAMERA_COMFORT_DISTANCE) - 1e-6;
  let best = { lift: 0, distance: -Infinity };
  let lastPitch = Number.NaN;
  for (const step of CAMERA_LIFT_STEPS) {
    const pitch = Math.max(basePitch, Math.min(CAMERA_MAX_LIFT_PITCH, basePitch + step));
    if (pitch === lastPitch) continue;
    lastPitch = pitch;
    const d = allowedAt(pitch);
    if (d >= good) return { lift: pitch - basePitch, distance: d };
    if (d > best.distance + 0.05) best = { lift: pitch - basePitch, distance: d };
  }
  return best;
}

/** Character opacity for a camera at `distance` from the pivot: 1 far away, 0 when very close. */
export function characterOpacity(distance: number): number {
  return clamp((distance - CAMERA_FADE_NEAR) / (CAMERA_FADE_FAR - CAMERA_FADE_NEAR), 0, 1);
}
