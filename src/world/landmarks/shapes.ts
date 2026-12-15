/**
 * Shape helpers shared by the landmark modules: ring tests, safe insets, parapet roofs, radial lofts
 * between rings of different vertex counts, and barrel-vault roofs along a ring's long axis.
 */
import { pointInPolygon } from '../collision';
import { ringArea } from '../worldData';
import type { Vec2 } from '../WorldQuery';
import { LandmarkBuilder, insetRing, plainMat, roofMat, lipMat, centroidOf } from './builder';
import type { Mat, V3 } from './builder';

export const PARAPET_H = 0.4;
export const LIP = 0.45;

export function inRing(p: Vec2, ring: readonly Vec2[]): boolean {
  return pointInPolygon(p, ring);
}

export function ringBounds(ring: readonly Vec2[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of ring) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minZ, maxZ };
}

/** Inset a hole ring: it grows by `d` (towards the solid). */
function growRing(ring: readonly Vec2[], d: number): Vec2[] {
  return insetRing(ring, d, -1);
}

/**
 * Inset a ring by `d` metres, or `null` when that collapses or leaves the original (thin parts of
 * irregular outlines): callers then try a smaller `d` or skip the feature.
 */
export function safeInset(ring: readonly Vec2[], d: number): Vec2[] | null {
  const r = insetRing(ring, d, 1);
  const a0 = Math.abs(ringArea(ring));
  const a1 = Math.abs(ringArea(r));
  if (!(a1 > 1) || a1 > a0 || ringArea(r) * ringArea(ring) < 0) return null;
  for (const p of r) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
    if (!pointInPolygon(p, ring) && !onRing(p, ring, 0.3)) return null;
  }
  // Every edge must keep its direction (a flipped edge is a collapsed corner: an inverted wall).
  for (let i = 0; i < ring.length; i++) {
    const k = (i + 1) % ring.length;
    const ox = ring[k]!.x - ring[i]!.x;
    const oz = ring[k]!.z - ring[i]!.z;
    const nx = r[k]!.x - r[i]!.x;
    const nz = r[k]!.z - r[i]!.z;
    if (ox * nx + oz * nz <= 0) return null;
  }
  return r;
}

/** Inset by `d`, shrinking the distance until the result is valid; null if even 0.3·d fails. */
export function insetOrNull(ring: readonly Vec2[], d: number): Vec2[] | null {
  for (const k of [1, 0.7, 0.5, 0.3]) {
    const r = safeInset(ring, d * k);
    if (r) return r;
  }
  return null;
}

function onRing(p: Vec2, ring: readonly Vec2[], tol: number): boolean {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
    if (Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t)) <= tol) return true;
  }
  return false;
}

/**
 * Flat roof with a parapet: the outer wall rises to `top`, the roof sits `PARAPET_H` lower, inset by
 * `LIP`, with a cream cap and the inner face of the parapet. Falls back to a plain roof for thin rings.
 */
export function parapetRoof(
  g: LandmarkBuilder,
  outline: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  top: number,
  roof: Mat,
  wall: Mat,
): void {
  const inner = Math.abs(ringArea(outline)) >= 60 ? safeInset(outline, LIP) : null;
  if (!inner) {
    g.cap(outline, holes, top, roof, true);
    return;
  }
  const grown = holes.map((h) => growRing(h, LIP));
  g.cap(outline, [inner], top, lipMat(), true);
  holes.forEach((h, i) => g.cap(grown[i]!, [h], top, lipMat(), true));
  g.cap(inner, grown, top - PARAPET_H, roof, true);
  g.walls(inner, top - PARAPET_H, top, wall, -1);
  for (const h of grown) g.walls(h, top - PARAPET_H, top, wall, 1);
}

/** Intersection of the ray from `c` at angle `a` with the farthest edge of `ring` (or null). */
export function rayRing(ring: readonly Vec2[], c: Vec2, a: number): Vec2 | null {
  const dx = Math.cos(a);
  const dz = Math.sin(a);
  let best = -1;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((p.x - c.x) * ez - (p.z - c.z) * ex) / den;
    const u = ((p.x - c.x) * dz - (p.z - c.z) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1 && t > best) best = t;
  }
  return best > 0 ? { x: c.x + dx * best, z: c.z + dz * best } : null;
}

/** `n` points of `ring` found by casting rays from `c` (star-shaped rings around `c`). */
export function radialRing(ring: readonly Vec2[], c: Vec2, n: number): Vec2[] {
  const out: Vec2[] = [];
  for (let k = 0; k < n; k++) {
    const p = rayRing(ring, c, (k / n) * Math.PI * 2);
    out.push(p ?? c);
  }
  return out;
}

/** Linear blend of two equally long rings. */
export function blendRings(a: readonly Vec2[], b: readonly Vec2[], t: number): Vec2[] {
  return a.map((p, i) => ({ x: p.x + (b[i]!.x - p.x) * t, z: p.z + (b[i]!.z - p.z) * t }));
}

/** Principal direction (unit vector) of a ring's vertices, with its centroid. */
export function principalAxis(ring: readonly Vec2[]): { c: Vec2; dx: number; dz: number } {
  const c = centroidOf(ring);
  let sxx = 0;
  let szz = 0;
  let sxz = 0;
  for (const p of ring) {
    const x = p.x - c.x;
    const z = p.z - c.z;
    sxx += x * x;
    szz += z * z;
    sxz += x * z;
  }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  return { c, dx: Math.cos(ang), dz: Math.sin(ang) };
}

/**
 * Barrel vault along a line: half-ellipse cross-section of half-width `hw` and rise `rise`, standing
 * on `y`, from `t0` to `t1` along the direction (dx, dz) from `c`, offset sideways by `side`. Ribs
 * alternate between two colours so the vault reads as a glazed roof.
 */
export function vault(
  g: LandmarkBuilder,
  c: Vec2,
  dx: number,
  dz: number,
  t0: number,
  t1: number,
  side: number,
  hw: number,
  y: number,
  rise: number,
  matA: Mat,
  matB: Mat,
  rib = 3,
  arcSegs = 8,
): void {
  const nx = -dz;
  const nz = dx;
  const slices = Math.max(1, Math.round((t1 - t0) / rib));
  const at = (t: number, theta: number): V3 => {
    const lateral = side + Math.cos(theta) * hw;
    return [c.x + dx * t + nx * lateral, y + Math.sin(theta) * rise, c.z + dz * t + nz * lateral];
  };
  for (let i = 0; i < slices; i++) {
    const ta = t0 + ((t1 - t0) * i) / slices;
    const tb = t0 + ((t1 - t0) * (i + 1)) / slices;
    const m = i % 2 === 0 ? matA : matB;
    for (let k = 0; k < arcSegs; k++) {
      const th0 = (k / arcSegs) * Math.PI;
      const th1 = ((k + 1) / arcSegs) * Math.PI;
      const mid: V3 = [
        c.x + dx * (ta + tb) * 0.5 + nx * (side + Math.cos((th0 + th1) / 2) * hw),
        y + Math.sin((th0 + th1) / 2) * rise * 2,
        c.z + dz * (ta + tb) * 0.5 + nz * (side + Math.cos((th0 + th1) / 2) * hw),
      ];
      // Outward = up and away from the vault's axis.
      const axis: V3 = [
        c.x + dx * (ta + tb) * 0.5 + nx * side,
        y,
        c.z + dz * (ta + tb) * 0.5 + nz * side,
      ];
      const hint: V3 = [mid[0] - axis[0], mid[1] - axis[1] + 0.1, mid[2] - axis[2]];
      g.quad(at(ta, th0), at(tb, th0), at(tb, th1), at(ta, th1), m, hint);
    }
  }
  // Half-disc end caps.
  for (const [t, sgn] of [
    [t0, -1],
    [t1, 1],
  ] as const) {
    const centre: V3 = [c.x + dx * t + nx * side, y, c.z + dz * t + nz * side];
    for (let k = 0; k < arcSegs; k++) {
      const th0 = (k / arcSegs) * Math.PI;
      const th1 = ((k + 1) / arcSegs) * Math.PI;
      g.tri(centre, at(t, th0), at(t, th1), matB, [dx * sgn, 0, dz * sgn]);
    }
  }
}

/** The extent of the line (c + t·d) that lies inside `ring`, shrunk by `margin` at both ends. */
export function lineExtent(
  ring: readonly Vec2[],
  c: Vec2,
  dx: number,
  dz: number,
  side: number,
  margin: number,
): [number, number] | null {
  const nx = -dz;
  const nz = dx;
  let lo = Infinity;
  let hi = -Infinity;
  for (let t = -400; t <= 400; t += 1) {
    const p = { x: c.x + dx * t + nx * side, z: c.z + dz * t + nz * side };
    if (inRing(p, ring)) {
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
  }
  if (!(hi - lo > 2 * margin + 4)) return null;
  return [lo + margin, hi - margin];
}

export { plainMat, roofMat, lipMat };

export interface Tier {
  /** Top of this tier above the ground base (m). */
  top: number;
  /** Inset of the tier outline from the full outline (m). */
  inset: number;
  wall: Mat;
  /** Colour of the terrace (or roof) at the top of the tier. */
  terrace: Mat;
}

/**
 * Stepped mass: each tier is the outline inset by its own amount, with a terrace ledge where it steps
 * back. Tiers that cannot be inset (thin outlines) are skipped. The last tier gets a parapet roof.
 */
export function steppedTiers(
  g: LandmarkBuilder,
  outline: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  y0: number,
  tiers: readonly Tier[],
): void {
  let ring: Vec2[] = [...outline];
  let ringHoles = holes;
  let yPrev = y0 - 0.6;
  const usable = tiers.map((t, i) => ({
    t,
    ring: i === 0 ? ring : t.inset > 0 ? insetOrNull(outline, t.inset) : ring,
  }));
  const valid = usable.filter((u) => u.ring !== null);
  valid.forEach((u, i) => {
    const t = u.t;
    ring = u.ring!;
    const yTop = y0 + t.top;
    g.walls(ring, yPrev, yTop, t.wall, 1);
    if (i === 0) for (const h of ringHoles) g.walls(h, yPrev, yTop, t.wall, -1);
    const next = valid[i + 1]?.ring;
    if (next) {
      g.cap(ring, [next], yTop, t.terrace, true);
      // Terrace ledge parapet: a low lip along the outer edge.
      g.walls(ring, yTop, yTop + 0.35, lipMat(), 1);
    } else {
      parapetRoof(g, ring, i === 0 ? ringHoles : [], yTop, t.terrace, t.wall);
    }
    yPrev = yTop;
    if (i === 0) ringHoles = holes;
  });
}
