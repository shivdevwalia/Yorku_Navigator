/** Per-frame bike pose written by the player controller and read by the bike model (no React renders). */
export const bikeView = {
  visible: false,
  /** Lean angle (rad), positive into an increasing-heading (left) turn. */
  lean: 0,
  /** Wheel angle (rad). */
  pedal: 0,
  /** Steering input −1..1 (positive = increasing heading). */
  steer: 0,
};

/** Rider offset while on the bike: seat height above the ground, metres. */
export const RIDER_SEAT_HEIGHT = 0.5;
