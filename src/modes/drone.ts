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

/**
 * Speed scales with height above ground: 18 m/s at the surface (faster than the boosted bike),
 * ~55 m/s near the ceiling; Shift doubles it.
 */
export function droneSpeed(agl: number, fast = false): number {
  const base = 18 + 0.17 * clamp(agl, 0, DRONE_MAX_Y);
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

/**
 * Launch spots (back from the player, and up). The high ones look down on the player; the low ones
 * pass under a door awning or a low overhang while still above the 3 m floor; the last ones sit
 * straight above the player, which is clear unless something hangs over them.
 */
export const LAUNCH_CANDIDATES = [
  { back: 16, up: 14 },
  { back: 9, up: 20 },
  { back: 3, up: 26 },
  { back: 16, up: 7 },
  { back: 10, up: 4.5 },
  { back: 0, up: 26 },
  { back: 0, up: 14 },
  { back: 0, up: 6 },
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

type Vec3 = { x: number; y: number; z: number };

/** How close (m) the drone may come to a wall or roof. */
export const DRONE_MARGIN = 0.8;

/** What the drone needs from the world to collide: segment hits with a surface normal. */
export interface DroneCollider {
  /** First solid hit along `from` → `to`: distance and unit normal (out of the solid), or null. */
  hit(from: Vec3, to: Vec3): { distance: number; normal: Vec3 } | null;
  /** True if `p` is inside a solid. */
  inside(p: Vec3): boolean;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/**
 * Move the drone by `d`, colliding with solids: it stops `margin` metres short of a wall or roof
 * (measured square to the surface) and slides along it with the rest of the move, so a move into a
 * wall at an angle keeps going sideways and a move away from it is never blocked. Corners are
 * handled by sliding again (up to four surfaces). A drone that is somehow inside a solid moves
 * freely, so it can always fly out.
 */
export function droneMove(c: DroneCollider, from: Vec3, d: Vec3, margin = DRONE_MARGIN): Vec3 {
  let pos = { x: from.x, y: from.y, z: from.z };
  if (c.inside(pos)) return { x: pos.x + d.x, y: pos.y + d.y, z: pos.z + d.z };
  let rem = { x: d.x, y: d.y, z: d.z };
  for (let iter = 0; iter < 4; iter++) {
    const len = Math.hypot(rem.x, rem.y, rem.z);
    if (len < 1e-6) break;
    const dir = { x: rem.x / len, y: rem.y / len, z: rem.z / len };
    // Probe past the end of the step so the clearance holds even when the step itself stops short
    // of the surface (fully for approaches within 60° of square-on).
    const reach = len + 2 * margin;
    const h = c.hit(pos, {
      x: pos.x + dir.x * reach,
      y: pos.y + dir.y * reach,
      z: pos.z + dir.z * reach,
    });
    if (!h) return { x: pos.x + rem.x, y: pos.y + rem.y, z: pos.z + rem.z };
    const n = h.normal;
    // Back off so the clearance square to the surface is `margin` (capped at grazing angles).
    const cos = Math.max(-dot(dir, n), 0.1);
    const adv = clamp(h.distance - margin / cos, 0, len);
    pos = { x: pos.x + dir.x * adv, y: pos.y + dir.y * adv, z: pos.z + dir.z * adv };
    rem = { x: dir.x * (len - adv), y: dir.y * (len - adv), z: dir.z * (len - adv) };
    // Slide: drop the part of the rest that goes into the surface.
    const into = dot(rem, n);
    if (into < 0) rem = { x: rem.x - n.x * into, y: rem.y - n.y * into, z: rem.z - n.z * into };
  }
  return pos;
}

/** What `chooseLaunch` needs from the world. */
export interface LaunchWorld {
  /** Distance to the first solid along the segment, or null if clear. */
  obstruction(from: Vec3, to: Vec3): number | null;
  inside(p: Vec3): boolean;
  groundHeight(x: number, z: number): number;
}

/**
 * Where the drone ends its launch glide: the first `LAUNCH_CANDIDATES` spot that the player can
 * see from the chest and that is not inside a solid. High spots behind the player (the follow
 * camera's side) first, then high spots in front and to either side (looking back at the player),
 * then low spots in 16 directions, which pass under a door awning: a player under one with the camera on
 * the building side launches out in front. Only if all of those are blocked does it rise straight up
 * as far as is clear (possibly below the `DRONE_MIN_AGL` floor under an overhang: `droneStep` then
 * never lets it sink lower). Never inside a solid.
 */
/** Turns tried for the low launch spots: 16 directions, nearest the camera side first. */
const ROUND = [
  0,
  ...Array.from({ length: 8 }, (_, i) => i + 1).flatMap((k) =>
    k === 8 ? [Math.PI] : [(k * Math.PI) / 8, (-k * Math.PI) / 8],
  ),
];

export function chooseLaunch(w: LaunchWorld, player: Vec3, orbitYaw: number): DroneState {
  const chest = { x: player.x, y: player.y + 1.2, z: player.z };
  const ok = (t: DroneState) => w.obstruction(chest, t) === null && !w.inside(t);
  const high = LAUNCH_CANDIDATES.filter((c) => c.back >= 0.5 && c.up >= 10);
  const low = LAUNCH_CANDIDATES.filter((c) => c.back >= 0.5 && c.up < 10);
  const overhead = LAUNCH_CANDIDATES.filter((c) => c.back < 0.5);
  const sides = [Math.PI, Math.PI / 2, -Math.PI / 2];
  // Camera side first (the usual case: the glide is short), then the other sides, then low spots
  // all round (an opening of a recessed door may be at any angle), then straight up.
  const order: [number, { back: number; up: number }][] = [
    ...high.map((c) => [0, c] as [number, typeof c]),
    ...sides.flatMap((t) => high.map((c) => [t, c] as [number, typeof c])),
    ...ROUND.flatMap((t) => low.map((c) => [t, c] as [number, typeof c])),
    ...overhead.map((c) => [0, c] as [number, typeof c]),
  ];
  for (const [turn, c] of order) {
    const t = launchPose(player, orbitYaw + turn, c.back, c.up);
    t.y = clampDroneY(t.y, w.groundHeight(t.x, t.z));
    if (ok(t)) return t;
  }
  const top = { x: chest.x, y: chest.y + 20, z: chest.z };
  const hit = w.obstruction(chest, top);
  const rise = hit === null ? 20 : Math.max(0, hit - DRONE_MARGIN);
  return launchPose(player, orbitYaw, 0, 1.2 + rise);
}

/** Hard floor (m above the terrain) the drone never goes below, even under a low overhang. */
export const DRONE_HARD_FLOOR = 0.6;

/**
 * One drone move with everything that limits it: collide and slide (`droneMove`), then the height
 * limits. Normally the drone stays at least `DRONE_MIN_AGL` above the terrain (rising ground pushes
 * it up) and below the ceiling. The push up never passes through a solid: under a low overhang (a
 * door awning, a covered walkway) it rises only to just below it, and then never sinks lower than
 * it already was. It never comes closer than `DRONE_HARD_FLOOR` to the ground, so it can't go
 * underground on flat or rising terrain.
 */
export function droneStep(
  w: DroneCollider & Pick<LaunchWorld, 'groundHeight'>,
  cur: Vec3,
  want: Vec3,
): Vec3 {
  const next = droneMove(w, cur, want);
  const g = w.groundHeight(next.x, next.z);
  let y = clampDroneY(next.y, g);
  if (y > next.y) {
    // Pushed up to the floor: only as far as is clear above.
    const h = w.hit(next, { x: next.x, y, z: next.z });
    if (h) {
      const reach = next.y + Math.max(0, h.distance - 0.05);
      y = Math.max(next.y, Math.min(cur.y, reach));
    }
  }
  y = Math.max(y, g + DRONE_HARD_FLOOR);
  return { x: next.x, y, z: next.z };
}

/** Vertical keys while flying: E and Space go up, Q goes down (Ctrl is not used: Ctrl+W closes the tab). */
export const FLY_UP_KEYS: readonly string[] = ['KeyE', 'Space'];
export const FLY_DOWN_KEYS: readonly string[] = ['KeyQ'];

/** Vertical intent (−1, 0 or 1) from the codes of the keys held, in any press / release order. */
export function verticalFromKeys(held: ReadonlySet<string>): number {
  const up = FLY_UP_KEYS.some((k) => held.has(k)) ? 1 : 0;
  const down = FLY_DOWN_KEYS.some((k) => held.has(k)) ? 1 : 0;
  return up - down;
}
