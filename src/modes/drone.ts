/** Pure drone (fly mode) limits and kinematics. */

export const DRONE_MIN_AGL = 3; // m above terrain
export const DRONE_MAX_Y = 300; // m above the campus datum
export const DRONE_MIN_PITCH = -1.5;
export const DRONE_MAX_PITCH = 1.5;

export interface DroneState {
  x: number;
  y: number;
  z: number;
  /** Look yaw: forward on the ground plane is (−sin yaw, −cos yaw), same as the orbit camera. */
  yaw: number;
  /** Radians, positive looks up. */
  pitch: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Speed scales with height above ground: ~10 m/s at the surface, ~60 m/s near the ceiling. */
export function droneSpeed(agl: number, fast = false): number {
  const base = 10 + 0.17 * clamp(agl, 0, DRONE_MAX_Y);
  return fast ? base * 2 : base;
}

/** Clamp a height to the allowed airspace given the ground height below it. */
export function clampDroneY(y: number, groundY: number): number {
  return clamp(y, groundY + DRONE_MIN_AGL, DRONE_MAX_Y);
}

export interface DroneInput {
  /** Strafe right (+), forward (+), vertical up (+), each −1..1. */
  right: number;
  forward: number;
  up: number;
  fast: boolean;
}

/** Desired displacement (before obstruction checks) for one frame. */
export function droneDelta(
  s: DroneState,
  input: DroneInput,
  agl: number,
  dt: number,
): { x: number; y: number; z: number } {
  const sp = droneSpeed(agl, input.fast) * dt;
  const fx = -Math.sin(s.yaw);
  const fz = -Math.cos(s.yaw);
  // Right vector on the ground plane (x east, z south): (−fz, fx).
  const dx = fx * input.forward + -fz * input.right;
  const dz = fz * input.forward + fx * input.right;
  const len = Math.hypot(dx, dz);
  const k = len > 1 ? 1 / len : 1;
  return { x: dx * k * sp, z: dz * k * sp, y: clamp(input.up, -1, 1) * sp * 0.8 };
}

/** Apply look deltas as produced by the shared input (dPitch > 0 = drag down = look up... see DroneCamera). */
export function applyLook(s: DroneState, dYaw: number, dPitch: number): DroneState {
  return {
    ...s,
    yaw: s.yaw + dYaw,
    pitch: clamp(s.pitch + dPitch, DRONE_MIN_PITCH, DRONE_MAX_PITCH),
  };
}

/** Unit forward vector (including pitch). */
export function droneForward(s: DroneState): { x: number; y: number; z: number } {
  const cp = Math.cos(s.pitch);
  return { x: -Math.sin(s.yaw) * cp, y: Math.sin(s.pitch), z: -Math.cos(s.yaw) * cp };
}
