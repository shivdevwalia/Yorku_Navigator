/** Pure drone (fly mode) limits and kinematics. */

import { CAMPUS_BBOX, latLonToLocal } from '../core/geo';

export const DRONE_MIN_AGL = 3; // m above terrain
/** Ceiling, m above the campus datum: high enough for the whole-campus view, low enough that the
 * flat ground beyond the data never fills the screen. */
export const DRONE_MAX_Y = 220;
export const DRONE_MIN_PITCH = -1.5;
export const DRONE_MAX_PITCH = 1.5;

/** How far past the campus data box the drone may fly, and the width of the soft stop band. */
export const FLY_MARGIN = 200;
export const FLY_SOFT_BAND = 150;

const bboxNW = latLonToLocal(CAMPUS_BBOX.maxLat, CAMPUS_BBOX.minLon);
const bboxSE = latLonToLocal(CAMPUS_BBOX.minLat, CAMPUS_BBOX.maxLon);
/** Horizontal fly area: the campus data box plus FLY_MARGIN (x east, z south). */
export const FLY_BOUNDS = {
  minX: bboxNW.x - FLY_MARGIN,
  maxX: bboxSE.x + FLY_MARGIN,
  minZ: bboxNW.z - FLY_MARGIN,
  maxZ: bboxSE.z + FLY_MARGIN,
} as const;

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

/** Speed scales with height above ground: ~10 m/s at the surface, ~47 m/s near the ceiling. */
export function droneSpeed(agl: number, fast = false): number {
  const base = 10 + 0.17 * clamp(agl, 0, DRONE_MAX_Y);
  return fast ? base * 2 : base;
}

/** Clamp a height to the allowed airspace given the ground height below it. */
export function clampDroneY(y: number, groundY: number): number {
  return clamp(y, groundY + DRONE_MIN_AGL, Math.max(DRONE_MAX_Y, groundY + DRONE_MIN_AGL));
}

export interface DroneInput {
  /** Strafe right (+), forward (+), vertical up (+), each −1..1. */
  right: number;
  forward: number;
  up: number;
  fast: boolean;
}

/** Desired displacement (before obstruction checks) for one step. */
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

/**
 * Apply the shared drag input (`input.lookYaw` / `input.lookPitch`, as `consumeLook` returns them)
 * to the drone. Drag right turns right (same as the orbit camera); drag down looks down. Pitch is
 * clamped so the view never flips.
 */
export function applyLook(s: DroneState, lookYaw: number, lookPitch: number): DroneState {
  return {
    ...s,
    yaw: s.yaw + lookYaw,
    pitch: clamp(s.pitch - lookPitch, DRONE_MIN_PITCH, DRONE_MAX_PITCH),
  };
}

/** Unit forward vector (including pitch). */
export function droneForward(s: DroneState): { x: number; y: number; z: number } {
  const cp = Math.cos(s.pitch);
  return { x: -Math.sin(s.yaw) * cp, y: Math.sin(s.pitch), z: -Math.cos(s.yaw) * cp };
}

/** Yaw and pitch (drone convention) that look from `from` towards `to`, pitch clamped. */
export function lookAtAngles(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const h = Math.hypot(dx, dz);
  return {
    yaw: h < 1e-6 ? 0 : Math.atan2(-dx, -dz),
    pitch: clamp(Math.atan2(dy, h), DRONE_MIN_PITCH, DRONE_MAX_PITCH),
  };
}

/** Launch spots tried in order (back from the player along the follow camera's side, and up). */
export const LAUNCH_CANDIDATES = [
  { back: 16, up: 14 },
  { back: 9, up: 20 },
  { back: 3, up: 26 },
] as const;

/**
 * Drone pose for a launch: `back` metres from the player on the side the follow camera is on
 * (`orbitYaw`: the camera sits at player + (sin yaw, cos yaw)), `up` metres above the player, and
 * looking at the player's chest, so the character is in frame when the glide ends.
 */
export function launchPose(
  player: { x: number; y: number; z: number },
  orbitYaw: number,
  back: number,
  up: number,
): DroneState {
  const pos = {
    x: player.x + Math.sin(orbitYaw) * back,
    y: player.y + up,
    z: player.z + Math.cos(orbitYaw) * back,
  };
  const a = lookAtAngles(pos, { x: player.x, y: player.y + 1, z: player.z });
  return { ...pos, yaw: back < 0.5 ? orbitYaw + Math.PI : a.yaw, pitch: a.pitch };
}

/**
 * Split a frame into equal sub-steps so the drone stays real-time at low frame rates: the frame is
 * capped at `maxFrame` (a tab switch must not teleport the drone) and each step is ≤ `maxStep`.
 */
export function droneSubsteps(
  delta: number,
  maxFrame = 0.25,
  maxStep = 1 / 30,
): { n: number; h: number } {
  const frame = clamp(delta, 0, maxFrame);
  if (frame <= 0) return { n: 0, h: 0 };
  const n = Math.ceil(frame / maxStep - 1e-9);
  return { n, h: frame / n };
}

/**
 * Move along one axis by `d` within [lo, hi], slowing outward motion smoothly inside the last
 * `band` metres (a soft stop instead of an invisible wall). Inward motion is never slowed.
 */
export function softBoundAxis(
  pos: number,
  d: number,
  lo: number,
  hi: number,
  band: number,
): number {
  let k = 1;
  if (d > 0) k = clamp((hi - pos) / band, 0, 1);
  else if (d < 0) k = clamp((pos - lo) / band, 0, 1);
  return clamp(pos + d * k, Math.min(lo, pos), Math.max(hi, pos));
}

/** Drone input is ignored while a modal panel (classes, quests, settings, help, big map) is open. */
export function droneInputBlocked(doc: { querySelector(s: string): unknown } | undefined): boolean {
  return !!doc?.querySelector('[aria-modal="true"]');
}

/**
 * Player beacon while flying: scale grows with camera distance so it stays readable from 300 m,
 * and it fades out close up where the character itself is visible.
 */
export function beaconScale(dist: number): number {
  return clamp(dist * 0.035, 1, 14);
}

export function beaconOpacity(dist: number): number {
  const t = clamp((dist - 12) / 22, 0, 1);
  return 0.9 * t * t * (3 - 2 * t);
}
