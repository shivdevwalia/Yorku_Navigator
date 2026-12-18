/**
 * Where to put the player when the app moves them along a route (Teleport, "Go" from a start place,
 * `?from=` deep links), and which way they should face. Pure: the caller says what is free space.
 *
 * Route polylines start and end at doors, which sit on a building's wall, so the raw end points
 * are never good places to stand: the player would overlap the wall (and be wedged, NAV-02) or the
 * camera would end up inside it (WALK-01).
 */

import { ARRIVAL_RADIUS } from './tracking';

export type Pt = readonly [number, number, number?];

/** True when a player can stand at (x, z): outside every wall with room around them. */
export type FreeFn = (x: number, z: number) => boolean;

export interface StandPoint {
  x: number;
  z: number;
  /** Facing (radians, 0 = south, π/2 = east), as the player controller uses it. */
  heading: number;
}

/** Facing (0 = south, π/2 = east) from a to b. */
export function headingOf(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(bx - ax, bz - az);
}

function cumulative(pl: readonly Pt[]): number[] {
  const s = [0];
  for (let i = 1; i < pl.length; i++)
    s.push(s[i - 1]! + Math.hypot(pl[i]![0] - pl[i - 1]![0], pl[i]![1] - pl[i - 1]![1]));
  return s;
}

/** The point `d` metres along the polyline (clamped to its ends). */
export function pointAlong(pl: readonly Pt[], d: number): [number, number] {
  if (pl.length === 0) return [0, 0];
  const s = cumulative(pl);
  const total = s[s.length - 1]!;
  const t = Math.max(0, Math.min(total, d));
  for (let i = 1; i < pl.length; i++) {
    if (s[i]! >= t) {
      const seg = s[i]! - s[i - 1]!;
      const f = seg > 0 ? (t - s[i - 1]!) / seg : 0;
      const a = pl[i - 1]!;
      const b = pl[i]!;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
  }
  const last = pl[pl.length - 1]!;
  return [last[0], last[1]];
}

export function polylineLength(pl: readonly Pt[]): number {
  const s = cumulative(pl);
  return s[s.length - 1]!;
}

/**
 * Facing along the route at distance `d`: towards the point `lookAhead` metres further on (so a
 * short kink right at the start does not decide the direction).
 */
export function routeHeading(pl: readonly Pt[], d = 0, lookAhead = 6): number {
  const a = pointAlong(pl, d);
  const total = polylineLength(pl);
  const b = pointAlong(pl, Math.min(total, d + lookAhead));
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) {
    const c = pointAlong(pl, Math.max(0, d - lookAhead));
    return headingOf(c[0], c[1], a[0], a[1]);
  }
  return headingOf(a[0], a[1], b[0], b[1]);
}

/** Free here and for `ahead` metres in the facing direction (sampled every metre). */
export function hasRoomAhead(p: StandPoint, isFree: FreeFn, ahead = 2): boolean {
  const dx = Math.sin(p.heading);
  const dz = Math.cos(p.heading);
  for (let k = 0; k <= ahead; k++) if (!isFree(p.x + dx * k, p.z + dz * k)) return false;
  return true;
}

/**
 * Start of a walk: the first free point at least `minAlong` metres along the route from its start
 * (the door on the wall), facing along the route. Falls back to the first free point at all, then
 * to the start itself.
 */
export function startStandPoint(pl: readonly Pt[], isFree: FreeFn, minAlong = 2): StandPoint {
  const total = polylineLength(pl);
  const limit = Math.min(total, 30);
  let fallback: StandPoint | null = null;
  for (let d = Math.min(minAlong, total); d <= limit + 1e-9; d += 0.5) {
    const [x, z] = pointAlong(pl, d);
    if (!isFree(x, z)) continue;
    const p = { x, z, heading: routeHeading(pl, d) };
    if (hasRoomAhead(p, isFree)) return p;
    fallback ??= p;
  }
  if (fallback) return fallback;
  const [x, z] = pointAlong(pl, 0);
  return { x, z, heading: routeHeading(pl, 0) };
}

/** Sideways offsets (m) tried when the route itself hugs a wall, nearest first. */
const LATERAL_OFFSETS = [0.6, -0.6, 1, -1, 1.5, -1.5];

/**
 * Teleport target in front of the destination: a free point about `back` metres before the end of
 * the route (the door), facing it, and always within `maxFromDoor` of the door so the arrival fires
 * on landing. Tries points on the route from `back` towards `maxFromDoor`, each also shifted up to
 * 1.5 m sideways (a door link that runs along a wall has no free point on the line itself). Falls
 * back to the point `back` metres before the door (the controller then steps out to free space).
 */
export function arrivalStandPoint(
  pl: readonly Pt[],
  isFree: FreeFn,
  back = 3,
  maxFromDoor = ARRIVAL_RADIUS - 0.5,
): StandPoint {
  const total = polylineLength(pl);
  const end = pl[pl.length - 1] ?? ([0, 0] as const);
  const facing = (x: number, z: number): number =>
    Math.hypot(end[0] - x, end[1] - z) > 0.5
      ? headingOf(x, z, end[0], end[1])
      : routeHeading(pl, Math.max(0, total - 1));
  const near = (x: number, z: number): boolean =>
    Math.hypot(end[0] - x, end[1] - z) <= maxFromDoor + 1e-9;
  const first = Math.min(back, total);
  for (let d = first; d <= Math.min(total, maxFromDoor) + 1e-9; d += 0.5) {
    const [x, z] = pointAlong(pl, total - d);
    if (near(x, z) && isFree(x, z)) return { x, z, heading: facing(x, z) };
    // Sideways from the route, across its direction here.
    const h = routeHeading(pl, Math.max(0, total - d - 1), 2);
    const nx = Math.cos(h);
    const nz = -Math.sin(h);
    for (const o of LATERAL_OFFSETS) {
      const lx = x + nx * o;
      const lz = z + nz * o;
      if (near(lx, lz) && isFree(lx, lz)) return { x: lx, z: lz, heading: facing(lx, lz) };
    }
  }
  const [x, z] = pointAlong(pl, Math.max(0, total - back));
  return { x, z, heading: facing(x, z) };
}
