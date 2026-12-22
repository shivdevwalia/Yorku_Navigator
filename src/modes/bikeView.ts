/** Per-frame bike pose written by the player controller and read by the bike model (no React renders). */
export const bikeView = {
  visible: false,
  /** Lean angle (rad), positive into an increasing-heading (left) turn. */
  lean: 0,
  /** Wheel angle (rad). */
  pedal: 0,
  /** Crank angle (rad): the pedals and the rider's legs. */
  crank: 0,
  /** Steering input −1..1 (positive = increasing heading). */
  steer: 0,
};

/**
 * The bike model is drawn larger than its physics size so it suits the chibi rider (MODE-14): the
 * wheel top reaches above the rider's knee. Physics (wheelbase, radius) are unchanged.
 */
export const BIKE_MODEL_SCALE = 1.2;

/** Rider offset while on the bike: seat height above the ground, metres (saddle at 0.94 × scale). */
export const RIDER_SEAT_HEIGHT = 0.5 + 0.94 * (BIKE_MODEL_SCALE - 1);
