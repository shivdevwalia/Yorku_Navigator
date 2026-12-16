/** Pure bike kinematics (no Three.js, no React). Units: metres, seconds, radians. */

export const BIKE_CRUISE = 5.5; // m/s
export const BIKE_BOOST = 8; // m/s with Shift
export const BIKE_ACCEL = 2.6; // m/s² pedalling
export const BIKE_BRAKE = 7; // m/s² braking
export const BIKE_COAST = 0.9; // m/s² rolling resistance with no input
export const BIKE_WHEELBASE = 1.1; // m
export const BIKE_RADIUS = 0.5; // collision radius, m
export const BIKE_MAX_LEAN = 0.42; // rad
export const WHEEL_RADIUS = 0.34; // m
/** Steering lock (rad) at standstill and at full boost speed: tight when slow, gentle when fast. */
export const STEER_LOCK_SLOW = 0.6;
export const STEER_LOCK_FAST = 0.1;
export const GRAVITY = 9.8;

export interface BikeState {
  x: number;
  z: number;
  /** Yaw, radians; 0 faces +z (south). Same convention as the walking heading. */
  heading: number;
  /** Forward speed, m/s (≥ 0). */
  speed: number;
  /** Smoothed steering input −1..1 (positive increases the heading). */
  steer: number;
  /** Lean angle, radians (positive leans into a right turn). */
  lean: number;
  /** Pedal / wheel phase, radians. */
  pedal: number;
}

export interface BikeInput {
  /** Steer −1..1; positive increases the heading (the controller passes −moveX so "right" turns right). */
  steer: number;
  /** Throttle (+) / brake (−), −1..1. */
  throttle: number;
  boost: boolean;
}

export function initialBike(x: number, z: number, heading: number, speed = 0): BikeState {
  return { x, z, heading, speed, steer: 0, lean: 0, pedal: 0 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Max steering angle at a speed: lerps from the slow to the fast lock. */
export function steerLock(speed: number): number {
  const t = clamp(speed / BIKE_BOOST, 0, 1);
  return STEER_LOCK_SLOW + (STEER_LOCK_FAST - STEER_LOCK_SLOW) * t;
}

/**
 * Yaw rate (rad/s) of a bicycle: v·tan(δ)/L. The rate fades to zero at a standstill (a bike
 * cannot pivot on the spot) and uses a floor of 0.8 m/s above that so slow turns stay tight.
 */
export function yawRate(speed: number, steerAngle: number): number {
  const authority = Math.min(1, speed / 1.2);
  const v = Math.max(speed, 0.8);
  return (authority * v * Math.tan(steerAngle)) / BIKE_WHEELBASE;
}

/** Turning radius (m) for a speed and steering input (−1..1); Infinity going straight. */
export function turningRadius(speed: number, steerInput: number): number {
  const w = yawRate(speed, steerInput * steerLock(speed));
  return Math.abs(w) < 1e-6 ? Infinity : Math.max(speed, 0.8) / Math.abs(w);
}

export function maxSpeed(boost: boolean): number {
  return boost ? BIKE_BOOST : BIKE_CRUISE;
}

/**
 * Advance the bike by `dt` (before collision). `slope` is the terrain rise per metre along the
 * heading (uphill > 0).
 */
export function stepBike(s: BikeState, input: BikeInput, dt: number, slope = 0): BikeState {
  const steer = s.steer + (clamp(input.steer, -1, 1) - s.steer) * damp(9, dt);
  const cap = maxSpeed(input.boost);
  let accel: number;
  if (input.throttle < -0.05) accel = BIKE_BRAKE * input.throttle;
  else if (input.throttle > 0.05)
    accel = s.speed < cap ? BIKE_ACCEL * input.throttle : -BIKE_COAST * 3;
  else accel = -BIKE_COAST;
  accel -= GRAVITY * clamp(slope, -0.3, 0.3) * 0.45; // hills slow you down / let you roll
  let speed = clamp(s.speed + accel * dt, 0, BIKE_BOOST + 1.5);
  if (input.throttle > 0.05 && s.speed < cap && speed > cap) speed = cap;

  const w = yawRate(speed, steer * steerLock(speed));
  const heading = s.heading + w * dt;
  const x = s.x + Math.sin(heading) * speed * dt;
  const z = s.z + Math.cos(heading) * speed * dt;

  // Lean into the turn: tan(lean) = v·ω / g.
  const leanTarget = clamp(Math.atan((speed * w) / GRAVITY), -BIKE_MAX_LEAN, BIKE_MAX_LEAN);
  const lean = s.lean + (leanTarget - s.lean) * damp(8, dt);
  const pedal = s.pedal + (speed / WHEEL_RADIUS) * dt;
  return { x, z, heading, speed, steer, lean, pedal };
}

/**
 * After collision resolution: slow down by however much of the commanded move was blocked, so
 * riding into a wall stops the bike instead of grinding along it at full speed.
 */
export function applyCollisionLoss(speed: number, commanded: number, actual: number): number {
  if (commanded < 1e-6) return speed;
  const ratio = clamp(actual / commanded, 0, 1);
  return ratio > 0.97 ? speed : speed * (0.25 + 0.75 * ratio) * ratio;
}
