/**
 * Feet on the pedals (MODE-14 follow-up). The Kenney mini characters have one bone per leg (no knee),
 * so a leg can only swing about the hip. To keep the sole on a pedal going round a circle, each leg
 * is aimed at its pedal (a pitch about the hip) and stretched along its length (the bone's local y
 * scale) so the ball of the foot reaches it: a two-parameter "IK" solved in closed form each frame.
 * Pure maths, no Three.js: the result is applied by `CharacterModel` on top of the idle clip (which
 * has no leg channels), from the bone's rest rotation every frame, so nothing accumulates.
 *
 * Frames:
 * - Character root frame ("char units", before CHARACTER_SCALE): y up, z forward, origin at the
 *   rider group, which sits at (y RIDER_SEAT_HEIGHT, z −RIDE.seatBack) in the bike's frame (scaled).
 * - Bike-model frame: see `src/modes/bikeCrank.ts` (scaled by BIKE_MODEL_SCALE in the scene).
 * Both lean by the same angle (the rider about the saddle, the bike about its ground point), so in
 * the fore-aft plane the mapping between them is a fixed translation and scale; leaning only shifts
 * the hips sideways a little and lowers them by a centimetre or two at full lean.
 */
import { CRANK, crankArmAngle, pedalOffset } from '../modes/bikeCrank';
import type { CrankSide } from '../modes/bikeCrank';
import { BIKE_MODEL_SCALE, RIDER_SEAT_HEIGHT } from '../modes/bikeView';
import { CHARACTER_SCALE } from './characters';
import { RIDE } from './riderPose';

/** Leg rig of the Kenney mini characters (all four share it), in char units. */
export const LEG = {
  /** Hip pivot (the leg bone's origin) in the root frame. */
  hipY: 0.17625,
  hipZ: -0.02875,
  /** Sole height in the root frame (the bone's rest length is hipY − soleY). */
  soleY: 0,
  /**
   * Where the pedal touches the sole, along the foot (root-frame z at rest): the ball of the foot,
   * a little ahead of the hip. The shoe sole runs from about −0.10 to +0.10.
   */
  contactZ: 0.03,
} as const;

/** Half the pedal's thickness (bike-model units): the sole rests on the pedal's top face. */
export const PEDAL_HALF_THICKNESS = 0.015;

export interface Point2 {
  /** Up. */
  y: number;
  /** Forward. */
  z: number;
}

/** Top of one pedal (where the sole rests) in the character root frame, at crank angle `crank`. */
export function pedalTarget(side: CrankSide, crank: number): Point2 {
  const e = pedalOffset(crankArmAngle(side, crank));
  const by = (CRANK.bbY + e.y + PEDAL_HALF_THICKNESS) * BIKE_MODEL_SCALE;
  const bz = (CRANK.bbZ + e.z) * BIKE_MODEL_SCALE;
  return {
    y: (by - RIDER_SEAT_HEIGHT) / CHARACTER_SCALE,
    z: (bz + RIDE.seatBack) / CHARACTER_SCALE,
  };
}

export interface LegReach {
  /** Rotation about the hip's x axis (rad); negative swings the foot forward. */
  pitch: number;
  /** Scale of the leg bone along its length (local y). */
  stretch: number;
}

const restLength = LEG.hipY - LEG.soleY;
const contactU = LEG.contactZ - LEG.hipZ;

/**
 * Pitch and stretch that put the ball of the foot of the leg on `side` (+1 left, −1 right) on its
 * pedal at crank angle `crank`.
 */
export function legReach(side: CrankSide, crank: number): LegReach {
  const p = pedalTarget(side, crank);
  const dy = p.y - LEG.hipY;
  const dz = p.z - LEG.hipZ;
  // Contact point in the leg's local frame is (y −stretch·L, z u); its distance from the hip is fixed
  // by the target: stretch·L = √(d² − u²).
  const d2 = dy * dy + dz * dz;
  const along = Math.sqrt(Math.max(d2 - contactU * contactU, 1e-8));
  const stretch = along / restLength;
  // A rotation about x by θ turns the angle atan2(z, y) by +θ.
  let pitch = Math.atan2(dz, dy) - Math.atan2(contactU, -along);
  if (pitch > Math.PI) pitch -= Math.PI * 2;
  if (pitch < -Math.PI) pitch += Math.PI * 2;
  return { pitch, stretch };
}

/** Where the ball of the foot ends up for a pitch and stretch (forward kinematics, root frame). */
export function footContact(reach: LegReach): Point2 {
  const y = -reach.stretch * restLength;
  const z = contactU;
  const c = Math.cos(reach.pitch);
  const s = Math.sin(reach.pitch);
  return { y: LEG.hipY + y * c - z * s, z: LEG.hipZ + y * s + z * c };
}

export interface RiderLegs {
  left: LegReach;
  right: LegReach;
}

/**
 * Both legs at crank angle `crank`, blended by the riding weight (0 = standing: no pitch, rest
 * length; 1 = seated: soles on the pedals), so getting on and off stays smooth.
 */
export function riderLegs(crank: number, weight: number): RiderLegs {
  const w = Math.max(0, Math.min(1, weight));
  const blend = (r: LegReach): LegReach => ({
    pitch: r.pitch * w,
    stretch: 1 + (r.stretch - 1) * w,
  });
  return { left: blend(legReach(1, crank)), right: blend(legReach(-1, crank)) };
}
