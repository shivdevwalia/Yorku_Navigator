/**
 * Riding pose for the Kenney mini characters (MODE-14). Their rig has one bone per limb (no knees or
 * elbows), so the pose is a set of rotations about the bones' local axes, added on top of the idle
 * clip: arms reach forward to the handlebars, the torso leans in, and the legs swing in opposite phase
 * with the crank, so the feet go round with the pedals. Pure logic: no Three.js.
 *
 * Sign convention (three.js, character facing +z): a negative pitch (about x) swings a hanging limb
 * forward; a positive pitch tips the torso forward.
 */

/** Crank turns per wheel turn (a low gear: the legs visibly keep up with the wheels). */
export const CRANK_PER_WHEEL = 0.55;

export const RIDE = {
  /** The rider sits this far back (m) from the bike's centre, on the saddle. */
  seatBack: 0.3,
  /** Arm scale while riding: the chibi arms (1.2 m) are far longer than the reach to the bars. */
  armScale: 0.78,
  /** Torso lean towards the bars (rad). */
  torso: 0.35,
  /** Head lifted back so the rider looks ahead, not down (rad). */
  head: -0.22,
  /** Arms forward and down to the bars (rad from hanging). */
  arm: -1.4,
  /**
   * Arms rolled in (rad about z, mirrored per side). The idle clip holds the arms 45° out from the
   * body (that is what read as "arms stuck out"); this brings them back to the grips, which are a
   * little wider than the shoulders.
   */
  armIn: 0.62,
  /** Mean leg swing (forward, towards the cranks) and the swing either side of it (rad). */
  leg: -0.5,
  legSwing: 0.42,
} as const;

export interface BoneOffset {
  /** Pitch (rad, about the bone's x axis). */
  x: number;
  /** Roll (rad, about the bone's z axis; arms only). */
  z: number;
}

export interface RiderPose {
  torso: BoneOffset;
  head: BoneOffset;
  armLeft: BoneOffset;
  armRight: BoneOffset;
  legLeft: BoneOffset;
  legRight: BoneOffset;
}

/** Crank angle (rad) from the wheel angle: it runs backwards when the bike rolls backwards. */
export function crankAngle(wheelAngle: number): number {
  return wheelAngle * CRANK_PER_WHEEL;
}

/**
 * The riding offsets at crank angle `crank`, scaled by `weight` (0 = not riding, 1 = fully seated) so
 * getting on and off blends smoothly.
 */
export function riderPose(crank: number, weight: number): RiderPose {
  const w = Math.max(0, Math.min(1, weight));
  const s = Math.sin(crank);
  const p = (x: number, z = 0): BoneOffset => ({ x: x * w, z: z * w });
  return {
    torso: p(RIDE.torso),
    head: p(RIDE.head),
    // Left is +x in the model: the idle clip rolls it by −45° about z (hand out); +z rolls it back in.
    armLeft: p(RIDE.arm, -RIDE.armIn),
    armRight: p(RIDE.arm, RIDE.armIn),
    legLeft: p(RIDE.leg + RIDE.legSwing * s),
    legRight: p(RIDE.leg - RIDE.legSwing * s),
  };
}
