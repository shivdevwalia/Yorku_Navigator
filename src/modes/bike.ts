/** Pure bike kinematics (no Three.js, no React). Units: metres, seconds, radians. */
import { crankAngle } from '../player/riderPose';

/**
 * Game speeds (faster than real riding, like walking): cruise and Shift boost, m/s. Displayed travel
 * times use a real riding pace instead (`REAL_BIKE_SPEED` in `travelTime.ts`).
 */
export const BIKE_CRUISE = 11; // m/s
export const BIKE_BOOST = 16; // m/s with Shift
export const BIKE_ACCEL = 5.5; // m/s² pedalling: cruise in about 2 s
export const BIKE_BRAKE = 14; // m/s² braking: stops from cruise in under a second
export const BIKE_COAST = 0.9; // m/s² rolling resistance with no input
export const BIKE_WHEELBASE = 1.1; // m
export const BIKE_RADIUS = 0.5; // collision radius, m
export const BIKE_MAX_LEAN = 0.42; // rad
export const WHEEL_RADIUS = 0.34; // m
/** Steering lock (rad) at standstill and at full boost speed: tight when slow, gentle when fast. */
export const STEER_LOCK_SLOW = 0.6;
export const STEER_LOCK_FAST = 0.1;
export const GRAVITY = 9.8;
/** Walking the bike backwards (S / ArrowDown once stopped), m/s and m/s². */
export const BIKE_REVERSE = 2.2;
export const BIKE_REVERSE_ACCEL = 3.5;
/**
 * Pedalling cadence: the crank follows the wheel in the low gear (`crankAngle`) at walking pace and
 * "shifts up" as the bike speeds up, levelling off at about 95 rpm, so boosting never spins the legs
 * absurdly.
 */
export const MAX_CADENCE = (95 / 60) * 2 * Math.PI; // rad/s
/** Turning on the spot when (nearly) stopped, rad/s at full steer: the rider shuffles the bike round. */
export const BIKE_PIVOT_RATE = 1.6;

export interface BikeState {
  x: number;
  z: number;
  /** Yaw, radians; 0 faces +z (south). Same convention as the walking heading. */
  heading: number;
  /** Speed along the heading, m/s: ≥ 0 riding, down to −BIKE_REVERSE when backing up. */
  speed: number;
  /** Smoothed steering input −1..1 (positive increases the heading). */
  steer: number;
  /** Lean angle, radians (positive leans into a right turn). */
  lean: number;
  /** Wheel phase, radians (the wheels roll with the speed). */
  pedal: number;
  /** Crank phase, radians (the rider's legs and the pedals; see `crankRate`). */
  crank: number;
}

export interface BikeInput {
  /** Steer −1..1; positive increases the heading (the controller passes −moveX so "right" turns right). */
  steer: number;
  /** Throttle (+) / brake, then reverse once stopped (−), −1..1. */
  throttle: number;
  boost: boolean;
}

export function initialBike(x: number, z: number, heading: number, speed = 0): BikeState {
  return { x, z, heading, speed, steer: 0, lean: 0, pedal: 0, crank: 0 };
}

/**
 * Crank angular speed (rad/s, signed like `speed`): the low gear's wheel ratio at low speed,
 * smoothly capped at `MAX_CADENCE`.
 */
export function crankRate(speed: number): number {
  return MAX_CADENCE * Math.tanh(crankAngle(speed / WHEEL_RADIUS) / MAX_CADENCE);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Max steering angle at a speed: lerps from the slow to the fast lock. */
export function steerLock(speed: number): number {
  const t = clamp(speed / BIKE_BOOST, 0, 1);
  return STEER_LOCK_SLOW + (STEER_LOCK_FAST - STEER_LOCK_SLOW) * t;
}

/**
 * Yaw rate (rad/s) of a bicycle: v·tan(δ)/L, with a floor of 0.8 m/s once moving so slow turns stay
 * tight. Going backwards the turn reverses, like a real bike. Near a standstill the rider pivots
 * the bike instead (see `pivotRate`).
 */
export function yawRate(speed: number, steerAngle: number): number {
  const a = Math.abs(speed);
  const authority = Math.min(1, a / 1.2);
  const v = Math.max(a, 0.8) * (speed < 0 ? -1 : 1);
  return (authority * v * Math.tan(steerAngle)) / BIKE_WHEELBASE;
}

/** Extra yaw rate when (nearly) stopped: full at 0 m/s, gone by 1.2 m/s, so a pinned bike can turn away. */
export function pivotRate(speed: number, steerInput: number): number {
  const fade = 1 - Math.min(1, Math.abs(speed) / 1.2);
  return BIKE_PIVOT_RATE * clamp(steerInput, -1, 1) * fade;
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
  const hill = GRAVITY * clamp(slope, -0.3, 0.3) * 0.45; // hills slow you down / let you roll
  let speed: number;
  if (s.speed < -1e-4) {
    // Backing up: S keeps reversing (slowly), anything else stops it.
    const target = input.throttle < -0.05 ? -BIKE_REVERSE * Math.min(1, -input.throttle) : 0;
    const rate = input.throttle > 0.05 ? BIKE_BRAKE : BIKE_REVERSE_ACCEL;
    speed = s.speed + clamp(target - s.speed, -rate * dt, rate * dt);
    if (input.throttle >= -0.05) speed = Math.min(speed, 0);
  } else if (input.throttle < -0.05 && s.speed < 0.05) {
    // Stopped and holding S: start backing up.
    speed = Math.max(-BIKE_REVERSE, s.speed - BIKE_REVERSE_ACCEL * -input.throttle * dt);
  } else {
    let accel: number;
    if (input.throttle < -0.05) accel = BIKE_BRAKE * input.throttle;
    else if (input.throttle > 0.05)
      accel = s.speed < cap ? BIKE_ACCEL * input.throttle : -BIKE_COAST * 3;
    else accel = -BIKE_COAST;
    accel -= hill;
    speed = clamp(s.speed + accel * dt, 0, BIKE_BOOST + 1.5);
    if (input.throttle > 0.05 && s.speed < cap && speed > cap) speed = cap;
  }

  const w = yawRate(speed, steer * steerLock(Math.abs(speed))) + pivotRate(speed, input.steer);
  const heading = s.heading + w * dt;
  const x = s.x + Math.sin(heading) * speed * dt;
  const z = s.z + Math.cos(heading) * speed * dt;

  // Lean into the turn: tan(lean) = v·ω / g.
  const leanTarget = clamp(Math.atan((speed * w) / GRAVITY), -BIKE_MAX_LEAN, BIKE_MAX_LEAN);
  const lean = s.lean + (leanTarget - s.lean) * damp(8, dt);
  const pedal = s.pedal + (speed / WHEEL_RADIUS) * dt;
  const crank = s.crank + crankRate(speed) * dt;
  return { x, z, heading, speed, steer, lean, pedal, crank };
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
