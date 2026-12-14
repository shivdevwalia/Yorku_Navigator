/** Pure movement helpers for the third-person controller (no Three.js, no React). */

/** Realistic campus speeds, metres per second. */
export const WALK_SPEED = 1.4;
export const RUN_SPEED = 4;
/** Collision radius of the player, metres. */
export const PLAYER_RADIUS = 0.4;

export const GROUND_ACCEL = 14; // m/s² speeding up on the ground
export const GROUND_DECEL = 18; // m/s² slowing down on the ground
export const AIR_CONTROL = 0.35; // fraction of ground accel while airborne
export const GRAVITY = 16; // m/s²
export const JUMP_SPEED = 5.2; // m/s → about 0.85 m jump height
export const TURN_RATE = 12; // damping rate for turning to face the move direction

/** Exponential smoothing factor for a given rate and dt (frame-rate independent). */
export function dampFactor(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/** Wrap an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = ((a % twoPi) + twoPi) % twoPi;
  if (r > Math.PI) r -= twoPi;
  return r;
}

/** Move angle `current` towards `target` along the shortest arc, with exponential smoothing. */
export function dampAngle(current: number, target: number, rate: number, dt: number): number {
  return current + wrapAngle(target - current) * dampFactor(rate, dt);
}

export interface Velocity2 {
  x: number;
  z: number;
}

/**
 * Accelerate the horizontal velocity towards `target` with a bounded acceleration, so starts and
 * stops feel smooth rather than instant.
 */
export function stepVelocity(
  current: Velocity2,
  target: Velocity2,
  dt: number,
  grounded: boolean,
): Velocity2 {
  const dx = target.x - current.x;
  const dz = target.z - current.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-9) return { x: target.x, z: target.z };
  const targetSpeed = Math.hypot(target.x, target.z);
  const currentSpeed = Math.hypot(current.x, current.z);
  const rate = targetSpeed >= currentSpeed ? GROUND_ACCEL : GROUND_DECEL;
  const maxDelta = rate * (grounded ? 1 : AIR_CONTROL) * dt;
  if (dist <= maxDelta) return { x: target.x, z: target.z };
  const k = maxDelta / dist;
  return { x: current.x + dx * k, z: current.z + dz * k };
}

export interface MoveIntent {
  /** Right (+) / left (−), −1..1, relative to the camera. */
  moveX: number;
  /** Forward (+) / back (−), −1..1, relative to the camera. */
  moveY: number;
  run: boolean;
}

/**
 * Convert input into a world-space horizontal target velocity. The camera looks along
 * (−sin(yaw), −cos(yaw)) in (x, z) when its orbit angle is `cameraYaw`.
 */
export function targetVelocity(
  intent: MoveIntent,
  cameraYaw: number,
  speedMultiplier = 1,
): Velocity2 {
  let ix = intent.moveX;
  let iy = intent.moveY;
  const mag = Math.hypot(ix, iy);
  if (mag < 1e-6) return { x: 0, z: 0 };
  if (mag > 1) {
    ix /= mag;
    iy /= mag;
  }
  const strength = Math.min(1, mag);
  const fx = -Math.sin(cameraYaw);
  const fz = -Math.cos(cameraYaw);
  // Right vector in (x east, z south): (−fz, fx).
  const dx = fx * iy + -fz * ix;
  const dz = fz * iy + fx * ix;
  const len = Math.hypot(dx, dz) || 1;
  const speed = (intent.run ? RUN_SPEED : WALK_SPEED) * strength * speedMultiplier;
  return { x: (dx / len) * speed, z: (dz / len) * speed };
}

export interface VerticalState {
  y: number;
  vy: number;
  grounded: boolean;
}

/**
 * Step vertical motion: follow the terrain while grounded (snapping down gentle slopes), fall
 * under gravity when walking off an edge or after jumping, land when reaching the ground.
 */
export function stepVertical(
  state: VerticalState,
  groundY: number,
  jump: boolean,
  dt: number,
  snapDown = 0.35,
): VerticalState {
  let { y, vy, grounded } = state;
  if (grounded) {
    if (jump) {
      vy = JUMP_SPEED;
      grounded = false;
    } else if (y - groundY <= snapDown) {
      return { y: groundY, vy: 0, grounded: true };
    } else {
      grounded = false; // walked off a ledge
      vy = 0;
    }
  }
  vy -= GRAVITY * dt;
  y += vy * dt;
  if (y <= groundY && vy <= 0) return { y: groundY, vy: 0, grounded: true };
  return { y, vy, grounded };
}
