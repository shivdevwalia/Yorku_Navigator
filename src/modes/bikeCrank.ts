/**
 * Crank and pedal pose for the bike model. Pure maths (no Three.js), shared phase with the rider's
 * legs: both read `crankAngle(bikeView.pedal)` from `src/player/riderPose.ts`, so the pedals turn
 * with the feet, backwards when reversing and not at all when stopped.
 *
 * Bike-model frame (before BIKE_MODEL_SCALE): x = the rider's left, y = up, z = forward. A crank arm
 * is built pointing up (+y) and turned about the x axis by its arm angle ψ, which takes (0, L, 0) to
 * (0, L·cos ψ, L·sin ψ): ψ grows as the top of the crank circle moves forward, the same sense as
 * the wheels when rolling forward.
 */
import { crankAngle } from '../player/riderPose';

/** Crank layout in the bike-model frame (metres before BIKE_MODEL_SCALE). */
export const CRANK = {
  /**
   * Bottom bracket (crank axle centre). Placed so that the riders' one-bone legs reach the pedals all
   * the way round with little stretching (0.85–1.23 × their length, see `src/player/riderFeet.ts`)
   * while always angled forward, like a cyclist's.
   */
  bbY: 0.58,
  bbZ: -0.1,
  /** Bottom bracket to pedal axle (short: a knee-less leg must stretch by the crank's diameter). */
  length: 0.07,
  /** Crank arm plane, either side of the frame. */
  armX: 0.15,
  /** Pedal centre, either side of the frame. */
  pedalX: 0.19,
} as const;

/** +1 = the rider's left (+x), −1 = the right. */
export type CrankSide = 1 | -1;

/**
 * Arm angle ψ (rad) of one crank at the rider's crank angle `crank`. The legs swing as
 * `leg ± swing·sin(crank)` (left +, right −; a negative pitch moves the foot forward), so the left
 * foot is furthest forward at sin(crank) = −1. The left pedal is forward-most there too when
 * ψ = crank + π; the right arm is opposite it (ψ = crank), as on a real bike.
 */
export function crankArmAngle(side: CrankSide, crank: number): number {
  return side === 1 ? crank + Math.PI : crank;
}

/** Pedal axle offset (y, z) from the bottom bracket at arm angle ψ. */
export function pedalOffset(psi: number, length: number = CRANK.length): { y: number; z: number } {
  return { y: length * Math.cos(psi), z: length * Math.sin(psi) };
}

/** Crank angle (rad) for the bike model from the wheel angle: the same source as the rider's legs. */
export function bikeCrankAngle(wheelAngle: number): number {
  return crankAngle(wheelAngle);
}
