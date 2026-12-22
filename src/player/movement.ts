/** Pure movement helpers for the third-person controller (no Three.js, no React). */

/**
 * Game speeds, metres per second: the default pace is a quick jog (a real walk at 1.4 m/s made
 * crossing campus take ~15 min, and 2.6 m/s still felt slow), Shift sprints. Route time estimates
 * still use a real walking pace (`DEFAULT_WALK_SPEED` in `core/route.ts`).
 */
export const WALK_SPEED = 4.5;
export const RUN_SPEED = 9;
/** Collision radius of the player, metres (wide enough that the arms stay out of walls). */
export const PLAYER_RADIUS = 0.45;

/** Largest simulation step (s): slower frames are split into sub-steps of at most this. */
export const MAX_SIM_STEP = 1 / 30;
/**
 * Longest frame (s) that is simulated in real time. Longer gaps (tab switches, compile stalls)
 * are cut to this so the player never jumps far in one frame; movement stays real-time down to 4 fps.
 */
export const MAX_FRAME_TIME = 0.25;

/**
 * Split a frame's `delta` into `count` equal sub-steps of `dt` seconds each, at most `maxStep`
 * long, after clamping the frame to `maxFrame`. Returns count 0 for a non-positive delta.
 */
export function subSteps(
  delta: number,
  maxStep = MAX_SIM_STEP,
  maxFrame = MAX_FRAME_TIME,
): { count: number; dt: number } {
  const frame = Math.min(delta, maxFrame);
  if (!(frame > 0)) return { count: 0, dt: 0 };
  const count = Math.max(1, Math.ceil(frame / maxStep - 1e-9));
  return { count, dt: frame / count };
}

export const GROUND_ACCEL = 20; // m/s² speeding up on the ground (full sprint in ~0.45 s)
export const GROUND_DECEL = 26; // m/s² slowing down on the ground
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
