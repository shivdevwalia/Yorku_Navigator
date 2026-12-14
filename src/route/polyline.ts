/**
 * Pure geometry for following a route: where along it is the player, how far off is the player,
 * which part is left to walk, and what is the next turn. No React, no three.js.
 */

export type XZPoint = readonly [number, number];

export interface PolylineIndex {
  pts: readonly XZPoint[];
  /** Cumulative distance (m) at each point; `cum[0] === 0`. */
  cum: readonly number[];
  length: number;
}

export function indexPolyline(pts: readonly XZPoint[]): PolylineIndex {
  const cum: number[] = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) acc += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    cum.push(acc);
  }
  return { pts, cum, length: acc };
}

export interface Projection {
  /** Distance along the route (m) of the closest point on it. */
  along: number;
  /** Distance (m) from the query position to that closest point. */
  lateral: number;
  /** Index of the segment (from point `segment` to `segment + 1`) holding the closest point. */
  segment: number;
  x: number;
  z: number;
}

export interface ProjectOptions {
  /** Previous `along`: search a window around it first (cheap, and avoids jumping across loops). */
  hintAlong?: number;
  /** Window behind the hint (m, default 20). */
  behind?: number;
  /** Window ahead of the hint (m, default 100). */
  ahead?: number;
}

function projectSegment(
  idx: PolylineIndex,
  i: number,
  x: number,
  z: number,
): { along: number; lateral: number; px: number; pz: number } {
  const a = idx.pts[i]!;
  const b = idx.pts[i + 1]!;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((x - a[0]) * dx + (z - a[1]) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a[0] + t * dx;
  const pz = a[1] + t * dz;
  return {
    along: idx.cum[i]! + t * Math.sqrt(len2),
    lateral: Math.hypot(x - px, z - pz),
    px,
    pz,
  };
}

/** Closest point on the route to (x, z). Returns null for routes with fewer than two points. */
export function projectOnPolyline(
  idx: PolylineIndex,
  x: number,
  z: number,
  options: ProjectOptions = {},
): Projection | null {
  const n = idx.pts.length;
  if (n < 2) return null;
  const search = (lo: number, hi: number): Projection | null => {
    let best: Projection | null = null;
    for (let i = 0; i < n - 1; i++) {
      if (idx.cum[i + 1]! < lo || idx.cum[i]! > hi) continue;
      const p = projectSegment(idx, i, x, z);
      if (!best || p.lateral < best.lateral) {
        best = { along: p.along, lateral: p.lateral, segment: i, x: p.px, z: p.pz };
      }
    }
    return best;
  };
  if (options.hintAlong !== undefined) {
    const h = options.hintAlong;
    const local = search(h - (options.behind ?? 20), h + (options.ahead ?? 100));
    // Close to the route inside the window: trust it. Otherwise fall back to the whole route.
    if (local && local.lateral <= 30) return local;
    const global = search(-Infinity, Infinity);
    if (local && global && global.lateral > local.lateral - 8) return local;
    return global;
  }
  return search(-Infinity, Infinity);
}

/** The part of the route still to walk: the projected point, then every later vertex. */
export function remainingPolyline(idx: PolylineIndex, proj: Projection): [number, number][] {
  const out: [number, number][] = [[proj.x, proj.z]];
  for (let i = proj.segment + 1; i < idx.pts.length; i++) {
    const p = idx.pts[i]!;
    const last = out[out.length - 1]!;
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) out.push([p[0], p[1]]);
  }
  if (out.length === 1) out.push([out[0]![0], out[0]![1]]);
  return out;
}

/** Point and unit tangent at a distance along the route (clamped to its ends). */
export function pointAtDistance(
  idx: PolylineIndex,
  d: number,
): { x: number; z: number; tx: number; tz: number } {
  const n = idx.pts.length;
  if (n === 0) return { x: 0, z: 0, tx: 0, tz: -1 };
  if (n === 1) return { x: idx.pts[0]![0], z: idx.pts[0]![1], tx: 0, tz: -1 };
  const s = Math.max(0, Math.min(idx.length, d));
  let i = 0;
  while (i < n - 2 && idx.cum[i + 1]! < s) i++;
  const a = idx.pts[i]!;
  const b = idx.pts[i + 1]!;
  const segLen = idx.cum[i + 1]! - idx.cum[i]!;
  const t = segLen > 0 ? (s - idx.cum[i]!) / segLen : 0;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return {
    x: a[0] + (b[0] - a[0]) * t,
    z: a[1] + (b[1] - a[1]) * t,
    tx: (b[0] - a[0]) / len,
    tz: (b[1] - a[1]) / len,
  };
}

/** Densify a polyline so no segment is longer than `maxSegment` (for draping on terrain). */
export function densify(pts: readonly XZPoint[], maxSegment: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (i > 0) {
      const a = pts[i - 1]!;
      const d = Math.hypot(p[0] - a[0], p[1] - a[1]);
      const k = Math.ceil(d / maxSegment);
      for (let j = 1; j < k; j++) {
        out.push([a[0] + ((p[0] - a[0]) * j) / k, a[1] + ((p[1] - a[1]) * j) / k]);
      }
    }
    out.push([p[0], p[1]]);
  }
  return out;
}

export interface StepLike {
  kind: string;
  text: string;
  distanceFromStart: number;
}

/**
 * The next instruction ahead of the player: the first non-`depart` step more than `slack` metres
 * further along the route than `along`. Always finds the final `arrive` step at the latest.
 */
export function nextStepIndex(steps: readonly StepLike[], along: number, slack = 3): number {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!;
    if (s.kind === 'depart') continue;
    if (s.distanceFromStart > along + slack) return i;
  }
  return steps.length > 0 ? steps.length - 1 : -1;
}
