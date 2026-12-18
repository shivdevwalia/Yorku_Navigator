/**
 * Open passages through buildings (OSM `tunnel=building_passage`: archways, covered drive-throughs).
 *
 * A passage is a centre line with a width and a clear height. It becomes one convex strip (a quad)
 * per line segment; the strips are cut out of the building's volumes up to the clear height and a
 * raised "lintel" volume fills the strip above it (see `buildingVolumes` in walkable.ts). So the
 * passage floor is walkable for routing and collision, and the camera still hits the lintel.
 *
 * This file is the geometry: strips, clipping a footprint to a strip, the walls of a footprint with
 * strips cut out of it. Pure logic, local metres (x east, z south).
 */
import type { XZ } from './data';

/** Default width (m) of a passage without an OSM `width`. */
export const PASSAGE_WIDTH = 3;
/** Default clear height (m above the building base) of a passage without an OSM `maxheight`. */
export const PASSAGE_CLEAR = 3;
/** The lintel above a passage is at least this thick (m): clear ≤ building height − this. */
export const PASSAGE_MIN_LINTEL = 0.5;
/** A passage end within this distance (m) of the outline, or outside it, opens through the wall. */
export const PASSAGE_END_SNAP = 1.5;
/** An inner passage end within this distance (m) of another passage's centre line is a junction. */
export const PASSAGE_JOINT_SNAP = 0.5;

export interface Passage {
  /** Source (OSM way `w123` or an override name), for logs. */
  id?: string;
  /** Centre line, at least 2 points. */
  points: XZ[];
  /** Width (m). */
  width: number;
  /** Clear height (m above the building base): the lintel's underside. */
  clear: number;
}

/**
 * The clear height above the building base for a passage whose floor (the terrain along its centre
 * line, sampled every 0.5 m, highest point) is `clearance` metres below the lintel. Buildings stand
 * on their lowest ground, so on a slope the floor of a passage can be well above the base.
 */
export function passageClear(
  points: readonly XZ[],
  clearance: number,
  base: number,
  ground: (x: number, z: number) => number,
): number {
  let floor = -Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
    for (let k = 0; k <= n; k++) {
      floor = Math.max(floor, ground(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n));
    }
  }
  if (!Number.isFinite(floor)) floor = base;
  return Math.max(0, floor - base) + clearance;
}

/** A strip cut out of a volume: a convex ring and the clear height above the building base. */
export interface PassageCut {
  ring: XZ[];
  clear: number;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/** Reads a building's optional `passages` array (see docs/DATA_FORMAT.md); bad entries are dropped. */
export function readPassages(v: unknown): Passage[] {
  if (!Array.isArray(v)) return [];
  const out: Passage[] = [];
  for (const p of v) {
    if (!isRec(p) || !Array.isArray(p.points)) continue;
    const points: XZ[] = [];
    for (const q of p.points) {
      const x = Array.isArray(q) ? num(q[0]) : isRec(q) ? num(q.x) : undefined;
      const z = Array.isArray(q) ? num(q[1]) : isRec(q) ? num(q.z) : undefined;
      if (x !== undefined && z !== undefined) points.push({ x, z });
    }
    if (points.length < 2) continue;
    const width = num(p.width);
    // `clear` (above the base) is filled in by the walkable step; fall back to `clearance`.
    const clear = num(p.clear) ?? num(p.clearance);
    out.push({
      ...(typeof p.id === 'string' ? { id: p.id } : {}),
      points,
      width: width !== undefined && width > 0.5 ? width : PASSAGE_WIDTH,
      clear: clear !== undefined && clear > 0 ? clear : PASSAGE_CLEAR,
    });
  }
  return out;
}

/** Twice the signed shoelace area (x·z' − x'·z). */
function area2(ring: readonly XZ[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return a;
}

export function pointInRing(x: number, z: number, ring: readonly XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export function ringDistance(x: number, z: number, ring: readonly XZ[]): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    best = Math.min(best, segDistance(x, z, ring[j]!, ring[i]!));
  }
  return best;
}

function segDistance(x: number, z: number, a: XZ, b: XZ): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
}

/**
 * The convex strips (quads, positive area) of a passage: one per segment of the centre line, half
 * the width to each side. Ends that open through the wall (outside `outline` or within
 * `PASSAGE_END_SNAP` of it; every end when no outline is given) run on by half the width + 1 m so
 * the strip clears the wall at any angle. Inner joints and ends that meet another passage of the
 * building (`others`, within `PASSAGE_JOINT_SNAP` of its centre line) run on by half the width, so
 * strips overlap round bends and junctions. An inner end that meets nothing (an inner door, as OSM
 * maps one at the end of the way, or a dead end) stops right there: its end wall carries the door.
 */
export function passageStrips(
  p: Passage,
  outline?: readonly XZ[],
  others: readonly Passage[] = [],
): XZ[][] {
  const pts = p.points;
  const hw = p.width / 2;
  const opens = (q: XZ) =>
    !outline ||
    !pointInRing(q.x, q.z, outline) ||
    ringDistance(q.x, q.z, outline) <= PASSAGE_END_SNAP;
  const meetsOther = (q: XZ) =>
    others.some((o) => {
      if (o === p) return false;
      for (let k = 0; k + 1 < o.points.length; k++) {
        if (segDistance(q.x, q.z, o.points[k]!, o.points[k + 1]!) <= PASSAGE_JOINT_SNAP)
          return true;
      }
      return false;
    });
  /** Run-on past a first / last centre-line point. */
  const endRun = (q: XZ) => (opens(q) ? hw + 1 : meetsOther(q) ? hw : 0);
  const out: XZ[][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-6) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    const ea = i === 0 ? endRun(a) : hw;
    const eb = i + 2 === pts.length ? endRun(b) : hw;
    const ax = a.x - ux * ea;
    const az = a.z - uz * ea;
    const bx = b.x + ux * eb;
    const bz = b.z + uz * eb;
    // Left normal (−uz, ux).
    const nx = -uz * hw;
    const nz = ux * hw;
    const quad = [
      { x: ax - nx, z: az - nz },
      { x: bx - nx, z: bz - nz },
      { x: bx + nx, z: bz + nz },
      { x: ax + nx, z: az + nz },
    ];
    out.push(area2(quad) >= 0 ? quad : quad.reverse());
  }
  return out;
}

/**
 * `subject` (any simple ring) clipped to a convex ring (Sutherland–Hodgman). Where the clip cuts a
 * concave subject into pieces they stay joined by zero-width bridges along the clip's edges.
 */
export function clipToConvex(subject: readonly XZ[], convex: readonly XZ[]): XZ[] {
  const s = area2(convex) >= 0 ? 1 : -1;
  let out: XZ[] = subject.map((p) => ({ x: p.x, z: p.z }));
  for (let i = 0; i < convex.length && out.length > 0; i++) {
    const c0 = convex[i]!;
    const c1 = convex[(i + 1) % convex.length]!;
    const side = (p: XZ) => s * ((c1.x - c0.x) * (p.z - c0.z) - (c1.z - c0.z) * (p.x - c0.x));
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const p = input[k]!;
      const q = input[(k + 1) % input.length]!;
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq);
        out.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
      }
    }
  }
  return out;
}

/** Absolute area of a ring. */
export function ringAreaAbs(ring: readonly XZ[]): number {
  return Math.abs(area2(ring)) / 2;
}

/** Parameter interval [t0, t1] of segment a→b inside a convex ring (Cyrus–Beck), or null. */
export function segmentInConvex(a: XZ, b: XZ, convex: readonly XZ[]): [number, number] | null {
  const s = area2(convex) >= 0 ? 1 : -1;
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (let i = 0; i < convex.length; i++) {
    const c0 = convex[i]!;
    const c1 = convex[(i + 1) % convex.length]!;
    // Inside: s · cross(c1 − c0, p − c0) ≥ 0, linear in t: f0 + t·df.
    const ex = c1.x - c0.x;
    const ez = c1.z - c0.z;
    const f0 = s * (ex * (a.z - c0.z) - ez * (a.x - c0.x));
    const df = s * (ex * dz - ez * dx);
    if (Math.abs(df) < 1e-12) {
      if (f0 < 0) return null;
      continue;
    }
    const t = -f0 / df;
    if (df > 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 >= t1) return null;
  }
  return t1 - t0 > 1e-9 ? [t0, t1] : null;
}

/** Sorted, merged parameter intervals of a→b inside any of the convex rings. */
export function segmentInCuts(a: XZ, b: XZ, cuts: readonly (readonly XZ[])[]): [number, number][] {
  const iv: [number, number][] = [];
  for (const c of cuts) {
    const r = segmentInConvex(a, b, c);
    if (r) iv.push(r);
  }
  iv.sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const r of iv) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/** Parameter intervals of a→b inside a (possibly concave) ring. */
function segmentInRing(a: XZ, b: XZ, ring: readonly XZ[]): [number, number][] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const ts: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p.x - a.x) * ez - (p.z - a.z) * ex) / den;
    const u = ((p.x - a.x) * dz - (p.z - a.z) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u < 1) ts.push(t);
  }
  ts.sort((m, n) => m - n);
  const bounds = [0, ...ts, 1];
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const t0 = bounds[i]!;
    const t1 = bounds[i + 1]!;
    if (t1 - t0 < 1e-9) continue;
    const m = (t0 + t1) / 2;
    if (pointInRing(a.x + dx * m, a.z + dz * m, ring)) out.push([t0, t1]);
  }
  return out;
}

/** `keep` minus `cut` (both sorted and disjoint). */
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
    if (k1 - lo > 1e-9) out.push([lo, k1]);
  }
  return out;
}

/** One wall of a footprint: a segment and its normal pointing out of the solid. */
export interface Wall {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  nx: number;
  nz: number;
  /** Index of the cut whose side this wall is (a passage wall); undefined on the outline / courtyards. */
  cut?: number;
}

/**
 * The walls of `outline` minus `holes` minus the convex `cuts`: the outline and courtyard edges
 * outside every cut, plus the cut edges that run through the solid. Each wall's normal points out
 * of the solid (into the open passage for a cut side).
 */
export function solidWalls(
  outline: readonly XZ[],
  holes: readonly (readonly XZ[])[],
  cuts: readonly (readonly XZ[])[],
): Wall[] {
  const out: Wall[] = [];
  const push = (a: XZ, b: XZ, iv: [number, number][], sign: number, cut?: number) => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-9) return;
    // Outward normal of a positively wound ring is (dz, −dx) / len.
    const nx = (sign * dz) / len;
    const nz = (-sign * dx) / len;
    for (const [t0, t1] of iv) {
      if ((t1 - t0) * len < 1e-4) continue;
      out.push({
        ax: a.x + dx * t0,
        az: a.z + dz * t0,
        bx: a.x + dx * t1,
        bz: a.z + dz * t1,
        nx,
        nz,
        ...(cut !== undefined ? { cut } : {}),
      });
    }
  };
  const ringWalls = (ring: readonly XZ[], outward: 1 | -1) => {
    const sign = (area2(ring) >= 0 ? 1 : -1) * outward;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      push(a, b, subtractIntervals([[0, 1]], segmentInCuts(a, b, cuts)), sign);
    }
  };
  ringWalls(outline, 1);
  for (const h of holes) ringWalls(h, -1);
  cuts.forEach((c, ci) => {
    // Normal into the cut (out of the solid): opposite of the cut's own outward normal.
    const sign = -(area2(c) >= 0 ? 1 : -1);
    const others = cuts.filter((_, k) => k !== ci);
    for (let i = 0; i < c.length; i++) {
      const a = c[i]!;
      const b = c[(i + 1) % c.length]!;
      let iv = segmentInRing(a, b, outline);
      for (const h of holes) iv = subtractIntervals(iv, segmentInRing(a, b, h));
      iv = subtractIntervals(iv, segmentInCuts(a, b, others));
      push(a, b, iv, sign, ci);
    }
  });
  return out;
}

/** Distance from (x, z) to the nearest wall. */
export function wallDistance(x: number, z: number, walls: readonly Wall[]): number {
  let best = Infinity;
  for (const w of walls) {
    best = Math.min(best, segDistance(x, z, { x: w.ax, z: w.az }, { x: w.bx, z: w.bz }));
  }
  return best;
}

/** True when the point is inside one of the convex cuts. */
export function inCuts(x: number, z: number, cuts: readonly (readonly XZ[])[]): boolean {
  for (const c of cuts) if (pointInRing(x, z, c)) return true;
  return false;
}
