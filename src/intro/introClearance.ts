/**
 * Roof clearance for the intro flight: samples the spline, finds where the camera passes too close
 * above a building, and lifts the nearest waypoints until it clears. Pure; tested.
 */
import { buildIntroPath } from './introPath';
import type { V3, Waypoint } from './introPath';

export interface Roof {
  outline: readonly { x: number; z: number }[];
  /** Roof height (m, world frame). */
  top: number;
}

/** Camera stays at least this far above any roof within `ROOF_RADIUS` (m). */
export const MIN_ROOF_CLEARANCE = 32;
export const ROOF_RADIUS = 18;

interface Indexed extends Roof {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function inRing(x: number, z: number, ring: readonly { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

const RING_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7, 0.7],
  [-0.7, 0.7],
  [0.7, -0.7],
  [-0.7, -0.7],
];

export function indexRoofs(roofs: readonly Roof[]): Indexed[] {
  return roofs.map((r) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of r.outline) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    return { ...r, minX, maxX, minZ, maxZ };
  });
}

/** Highest roof within `radius` of (x, z); -Infinity when none. */
export function roofTopNear(
  x: number,
  z: number,
  roofs: readonly Indexed[],
  radius = ROOF_RADIUS,
): number {
  let top = -Infinity;
  for (const r of roofs) {
    if (r.top <= top) continue;
    if (x < r.minX - radius || x > r.maxX + radius || z < r.minZ - radius || z > r.maxZ + radius) {
      continue;
    }
    for (const [ox, oz] of RING_OFFSETS) {
      if (inRing(x + ox * radius, z + oz * radius, r.outline)) {
        top = r.top;
        break;
      }
    }
  }
  return top;
}

const SAMPLES = 360;

/** Worst shortfall (m, positive = too low) of the path against the roofs, up to progress `uMax`. */
export function worstRoofDeficit(
  wps: readonly Waypoint[],
  roofs: readonly Indexed[],
  minClear = MIN_ROOF_CLEARANCE,
  uMax = 1,
): { deficit: number; u: number } {
  const path = buildIntroPath(wps);
  let worst = { deficit: -Infinity, u: 0 };
  for (let k = 0; k <= SAMPLES; k++) {
    const u = (k / SAMPLES) * uMax;
    const p = path.sample(u).pos;
    const top = roofTopNear(p.x, p.z, roofs);
    if (top === -Infinity) continue;
    const d = top + minClear - p.y;
    if (d > worst.deficit) worst = { deficit: d, u };
  }
  return worst;
}

/**
 * Raises the waypoints around any too-low stretch until the whole flight (up to the swoop-down
 * waypoint; the final descent to the player is exempt) clears every roof. The first and last
 * waypoints keep their positions except the opener, which is only ever raised.
 */
export function ensureRoofClearance(
  wps: readonly Waypoint[],
  roofs: readonly Roof[],
  minClear = MIN_ROOF_CLEARANCE,
): Waypoint[] {
  const idx = indexRoofs(roofs);
  const cur = wps.map((w) => ({ pos: { ...w.pos } as V3, look: w.look }));
  if (cur.length < 3 || idx.length === 0) return cur;
  for (let iter = 0; iter < 12; iter++) {
    const path = buildIntroPath(cur);
    const uMax = path.waypointU[cur.length - 2]!;
    const { deficit, u } = worstRoofDeficit(cur, idx, minClear, uMax);
    if (deficit <= 0.01) break;
    // Waypoints either side of u share the lift, weighted by closeness.
    const wu = path.waypointU;
    let hi = wu.findIndex((v) => v >= u);
    if (hi < 0) hi = cur.length - 2;
    hi = Math.min(Math.max(hi, 1), cur.length - 2);
    const lo = Math.max(0, hi - 1);
    const targets = lo === hi ? [hi] : [lo, hi];
    for (const i of targets) {
      if (i === cur.length - 1) continue;
      cur[i]!.pos.y += deficit * 1.05 + 1;
    }
  }
  return cur;
}

/** On the final approach the camera may not pass this close (m, vertically) over a roof just below it. */
export const APPROACH_CLEARANCE = 45;
/** Radius (m) of "just below" for the approach check: the roof under the camera, not its neighbours. */
export const APPROACH_RADIUS = 10;
/** The last metres (horizontal, to the end pose) of the approach are exempt: the follow camera sits there. */
export const APPROACH_EXEMPT = 12;

/**
 * How badly the final approach (last waypoint pair) skims a roof: the worst `roof + APPROACH_CLEARANCE − y`
 * over the samples more than `APPROACH_EXEMPT` from the end (positive = a roof fills the view). Pure.
 */
export function approachPenalty(wps: readonly Waypoint[], roofs: readonly Indexed[]): number {
  const n = wps.length;
  if (n < 2) return -Infinity;
  const path = buildIntroPath(wps);
  const u0 = path.waypointU[n - 2]!;
  const end = wps[n - 1]!.pos;
  let worst = -Infinity;
  for (let k = 0; k <= 80; k++) {
    const u = u0 + ((1 - u0) * k) / 80;
    const p = path.sample(u).pos;
    if (Math.hypot(p.x - end.x, p.z - end.z) <= APPROACH_EXEMPT) continue;
    const top = roofTopNear(p.x, p.z, roofs, APPROACH_RADIUS);
    if (top === -Infinity) continue;
    worst = Math.max(worst, top + APPROACH_CLEARANCE - p.y);
  }
  return worst;
}
