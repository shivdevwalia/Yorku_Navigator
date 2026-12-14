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
