/** Pedestrians step aside and slow down when the player is close. Pure, allocation-free. */

/** Distance (m) within which a pedestrian reacts to the player. */
export const AVOID_RADIUS = 1.5;
/** Largest sideways step (m). */
export const AVOID_STEP = 0.7;

export interface Avoid {
  /** Multiplier on walking speed (0.25–1). */
  speed: number;
  /** Target sideways offset (world x/z, metres) away from the player. */
  offX: number;
  offZ: number;
}

/** Reaction of a pedestrian at (x, z) to the player at (px, pz). */
export function avoidPlayer(
  x: number,
  z: number,
  px: number,
  pz: number,
  out: Avoid,
  radius = AVOID_RADIUS,
): Avoid {
  const dx = x - px;
  const dz = z - pz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= radius * radius) {
    out.speed = 1;
    out.offX = 0;
    out.offZ = 0;
    return out;
  }
  const d = Math.sqrt(d2);
  const k = 1 - d / radius; // 0 at the edge, 1 on top of the player
  out.speed = 1 - 0.75 * k;
  if (d < 1e-4) {
    out.offX = AVOID_STEP;
    out.offZ = 0;
  } else {
    out.offX = (dx / d) * AVOID_STEP * k;
    out.offZ = (dz / d) * AVOID_STEP * k;
  }
  return out;
}
