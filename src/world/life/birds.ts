/** Birds circling over open ground on sine/circle paths (no flocking simulation needed). */

export interface Flock {
  x: number;
  z: number;
  /** Mean radius (m) of the circle and height above the ground (m). */
  radius: number;
  altitude: number;
  /** Angular speed (rad/s); the sign sets the circling direction. */
  omega: number;
  phase: number;
  size: number;
}

export interface BirdPose {
  x: number;
  /** Height above the flock's ground height. */
  y: number;
  z: number;
  yaw: number;
  /** Bank angle into the turn. */
  roll: number;
}

export function makeFlock(site: { x: number; z: number }, rng: () => number, size: number): Flock {
  return {
    x: site.x,
    z: site.z,
    radius: 30 + rng() * 40,
    altitude: 38 + rng() * 22,
    omega: (0.12 + rng() * 0.08) * (rng() < 0.5 ? -1 : 1),
    phase: rng() * Math.PI * 2,
    size,
  };
}

export function birdPose(f: Flock, i: number, t: number, out: BirdPose): BirdPose {
  const a = f.phase + t * f.omega + i * 0.55;
  const r = f.radius * (1 + 0.14 * Math.sin(i * 1.7 + t * 0.21));
  out.x = f.x + Math.cos(a) * r;
  out.z = f.z + Math.sin(a) * r;
  out.y = f.altitude + 3 * Math.sin(i * 2.1 + t * 0.4) + i * 0.7;
  const dir = Math.sign(f.omega) || 1;
  // Tangent of the circle in the direction of travel (x = -sin·dir, z = cos·dir).
  out.yaw = Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir);
  out.roll = -0.35 * dir;
  return out;
}
