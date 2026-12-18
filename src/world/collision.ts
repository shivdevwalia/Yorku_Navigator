/**
 * Pure 2D collision math (circle vs polygon, segment vs polygon). No Three.js, no React.
 * Works in the horizontal plane: Vec2 `{x, z}` with x = east, z = south.
 */
import {
  inCuts,
  segmentInCuts,
  solidWalls,
  subtractIntervals as cutIntervals,
} from '../core/passage';
import type { Wall } from '../core/passage';
import type { Vec2 } from './WorldQuery';

const EPS = 1e-9;

/** A polygonal footprint with a precomputed bounding box (cheap broad-phase rejection). */
export interface Obstacle {
  readonly points: readonly Vec2[];
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** +1 if the points have positive shoelace area, -1 otherwise (finds outward edge normals). */
  readonly winding: 1 | -1;
  /** Courtyards: the obstacle is solid inside `points` but not inside any hole. */
  readonly holes?: readonly Obstacle[];
  /** Open passages (convex rings, may reach past the outline): not solid. */
  readonly cuts?: readonly (readonly Vec2[])[];
  /** With `cuts`: the walls (outline and holes minus the cuts, plus the passage sides). */
  readonly walls?: readonly Wall[];
}

export function makeObstacle(
  points: readonly Vec2[],
  holes?: readonly Obstacle[],
  cuts?: readonly (readonly Vec2[])[],
): Obstacle {
  if (points.length < 3) throw new Error('An obstacle needs at least 3 points');
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
    area2 += p.x * q.z - q.x * p.z;
  }
  const winding = area2 >= 0 ? 1 : -1;
  const ob: Obstacle =
    holes && holes.length > 0
      ? { points, minX, maxX, minZ, maxZ, winding, holes }
      : { points, minX, maxX, minZ, maxZ, winding };
  if (!cuts || cuts.length === 0) return ob;
  const walls = solidWalls(
    points,
    (holes ?? []).map((h) => h.points),
    cuts,
  );
  return { ...ob, cuts, walls };
}

/** Axis-aligned rectangle as an obstacle. */
export function rectObstacle(minX: number, minZ: number, maxX: number, maxZ: number): Obstacle {
  return makeObstacle([
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
  ]);
}

export function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz;
  if (len2 < EPS) return { x: a.x, z: a.z };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2));
  return { x: a.x + abx * t, z: a.z + abz * t };
}

export function pointInPolygon(p: Vec2, points: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** True if `p` is inside the obstacle's outline and outside all of its holes. */
export function pointInObstacle(p: Vec2, ob: Obstacle): boolean {
  if (!pointInPolygon(p, ob.points)) return false;
  if (ob.holes) for (const h of ob.holes) if (pointInPolygon(p, h.points)) return false;
  return !(ob.cuts && inCuts(p.x, p.z, ob.cuts));
}

/**
 * If a circle (centre `p`, radius `r`) overlaps the obstacle, return the nearest non-overlapping
 * centre position; otherwise `null`. A centre that is inside the polygon is pushed out through the
 * nearest edge.
 */
export function pushOutOfObstacle(p: Vec2, r: number, ob: Obstacle): Vec2 | null {
  if (p.x < ob.minX - r || p.x > ob.maxX + r || p.z < ob.minZ - r || p.z > ob.maxZ + r) {
    return null;
  }
  let bestD2 = Infinity;
  let best: Vec2 = p;
  let bestEdge = 0;
  let bestRing: Obstacle = ob;
  const scan = (ring: Obstacle) => {
    const pts = ring.points;
    for (let i = 0; i < pts.length; i++) {
      const q = closestPointOnSegment(p, pts[i]!, pts[(i + 1) % pts.length]!);
      const d2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = q;
        bestEdge = i;
        bestRing = ring;
      }
    }
  };
  let wall: Wall | null = null;
  if (ob.walls) {
    // Passages cut through: the walls are a list of segments with their own normals.
    for (const w of ob.walls) {
      const q = closestPointOnSegment(p, { x: w.ax, z: w.az }, { x: w.bx, z: w.bz });
      const d2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = q;
        wall = w;
      }
    }
  } else {
    scan(ob);
    if (ob.holes) for (const h of ob.holes) scan(h);
  }
  const inside = pointInObstacle(p, ob);
  if (!inside && bestD2 >= r * r) return null;

  if (!inside && bestD2 > EPS) {
    // Outside but too close: push radially away from the closest boundary point (round corners).
    const d = Math.sqrt(bestD2);
    return { x: best.x + ((p.x - best.x) / d) * r, z: best.z + ((p.z - best.z) / d) * r };
  }
  // Inside (or exactly on the boundary): leave through the nearest edge, out of the solid. That is
  // the ring's outward normal for the outline and the opposite way (into the courtyard) for a hole.
  if (wall) return { x: best.x + wall.nx * r, z: best.z + wall.nz * r };
  if (ob.walls) return null; // no walls at all (the cuts open everything)
  const pts = bestRing.points;
  const a = pts[bestEdge]!;
  const b = pts[(bestEdge + 1) % pts.length]!;
  const ex = b.x - a.x;
  const ez = b.z - a.z;
  const len = Math.hypot(ex, ez) || 1;
  // For positive shoelace area the outward normal of edge (ex, ez) is (ez, -ex) / len.
  const sgn = bestRing === ob ? ob.winding : -bestRing.winding;
  const nx = (sgn * ez) / len;
  const nz = (-sgn * ex) / len;
  return { x: best.x + nx * r, z: best.z + nz * r };
}

/** Push a circle out of every obstacle it overlaps, iterating so corners settle. */
export function resolvePenetration(
  p: Vec2,
  r: number,
  obstacles: readonly Obstacle[],
  iterations = 6,
): Vec2 {
  let cur = p;
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (const ob of obstacles) {
      const fixed = pushOutOfObstacle(cur, r, ob);
      if (fixed) {
        cur = fixed;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return cur;
}

export interface MoveOptions {
  /** Largest distance moved per sub-step. Defaults to half the radius, which cannot tunnel. */
  maxStep?: number;
}

/**
 * Move a circle from `prev` to `next` in small sub-steps, pushing it out of obstacles after each
 * one. Because the centre moves at most `r / 2` per sub-step and starts outside every obstacle, it
 * can never skip across a wall, however thin, and sliding along walls falls out of the push-out.
 */
export function moveCircle(
  prev: Vec2,
  next: Vec2,
  r: number,
  obstacles: readonly Obstacle[],
  opts: MoveOptions = {},
): Vec2 {
  const dx = next.x - prev.x;
  const dz = next.z - prev.z;
  const dist = Math.hypot(dx, dz);
  if (dist < EPS) return resolvePenetration(prev, r, obstacles);
  const maxStep = Math.max(opts.maxStep ?? r * 0.5, 1e-3);
  // Cap the sub-step count so absurd jumps (teleports) can't stall a frame.
  const steps = Math.min(256, Math.max(1, Math.ceil(dist / maxStep)));
  let cur = resolvePenetration(prev, r, obstacles);
  for (let i = 1; i <= steps; i++) {
    cur = resolvePenetration({ x: cur.x + dx / steps, z: cur.z + dz / steps }, r, obstacles);
  }
  return cur;
}

/**
 * Parameter intervals `[t0, t1]` (0..1 along segment a→b) where the segment lies inside the polygon,
 * in increasing order.
 */
export function segmentInsideIntervals(
  a: Vec2,
  b: Vec2,
  points: readonly Vec2[],
): [number, number][] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const ts: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const denom = dx * ez - dz * ex;
    if (Math.abs(denom) < EPS) continue; // parallel
    const t = ((p.x - a.x) * ez - (p.z - a.z) * ex) / denom;
    const u = ((p.x - a.x) * dz - (p.z - a.z) * dx) / denom;
    if (t > 0 && t < 1 && u >= 0 && u < 1) ts.push(t);
  }
  ts.sort((m, n) => m - n);
  const bounds = [0, ...ts, 1];
  const out: [number, number][] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const t0 = bounds[i]!;
    const t1 = bounds[i + 1]!;
    if (t1 - t0 < EPS) continue;
    const mid = (t0 + t1) / 2;
    if (pointInPolygon({ x: a.x + dx * mid, z: a.z + dz * mid }, points)) {
      const last = out[out.length - 1];
      if (last && Math.abs(last[1] - t0) < EPS) last[1] = t1;
      else out.push([t0, t1]);
    }
  }
  return out;
}

/** Remove the intervals `cut` (sorted, disjoint) from `keep` (sorted, disjoint). */
export function subtractIntervals(
  keep: readonly [number, number][],
  cut: readonly [number, number][],
): [number, number][] {
  const out: [number, number][] = [];
  for (const [k0, k1] of keep) {
    let lo = k0;
    for (const [c0, c1] of cut) {
      if (c1 <= lo || c0 >= k1) continue;
      if (c0 > lo) out.push([lo, c0]);
      lo = Math.max(lo, c1);
    }
    if (lo < k1) out.push([lo, k1]);
  }
  return out;
}

/** Like `segmentInsideIntervals`, but for the solid part of an obstacle (outline minus holes). */
export function segmentSolidIntervals(a: Vec2, b: Vec2, ob: Obstacle): [number, number][] {
  let out = segmentInsideIntervals(a, b, ob.points);
  if (ob.holes) {
    for (const h of ob.holes) out = subtractIntervals(out, segmentInsideIntervals(a, b, h.points));
  }
  if (ob.cuts) out = cutIntervals(out, segmentInCuts(a, b, ob.cuts));
  return out;
}

/** True if a circle (centre `p`, radius `r`) overlaps any of the obstacles. */
export function circleOverlaps(p: Vec2, r: number, obstacles: readonly Obstacle[]): boolean {
  for (const ob of obstacles) if (pushOutOfObstacle(p, r, ob) !== null) return true;
  return false;
}

/**
 * If a circle at `p` overlaps an obstacle (e.g. it was teleported inside a building), the nearest
 * spot where it is clear of all of them; `null` if it is already clear. First tries the push-out
 * through the nearest wall; when that lands in a neighbouring footprint, searches rings of growing
 * radius (step `step`, up to `maxRadius`) for the closest free point.
 */
export function nearestFreePoint(
  p: Vec2,
  r: number,
  obstacles: readonly Obstacle[],
  maxRadius = 80,
  step = 0.5,
): Vec2 | null {
  if (!circleOverlaps(p, r, obstacles)) return null;
  const margin = 0.02; // land a hair clear of the wall, not exactly on it
  const pushed = resolvePenetration(p, r + margin, obstacles, 8);
  if (!circleOverlaps(pushed, r, obstacles)) return pushed;
  for (let d = step; d <= maxRadius; d += step) {
    const n = Math.min(64, Math.max(8, Math.ceil((2 * Math.PI * d) / step)));
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const q = { x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d };
      if (circleOverlaps(q, r + margin, obstacles)) continue;
      // Refine: pull the candidate back towards p while it stays free (closest point on this ray).
      let lo = Math.max(0, d - step);
      let hi = d;
      for (let it = 0; it < 6; it++) {
        const mid = (lo + hi) / 2;
        const m = { x: p.x + Math.cos(a) * mid, z: p.z + Math.sin(a) * mid };
        if (circleOverlaps(m, r + margin, obstacles)) lo = mid;
        else hi = mid;
      }
      if (hi < bestD) {
        bestD = hi;
        best = { x: p.x + Math.cos(a) * hi, z: p.z + Math.sin(a) * hi };
      }
    }
    if (best) return best;
  }
  return null;
}
