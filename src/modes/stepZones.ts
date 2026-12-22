/**
 * Bikes can't ride stairs. The world has no stair geometry, so stairs come from navgraph edges of
 * kind `steps`: the bike dismounts when it is about to ride onto one (and you can't mount while
 * standing on one). Merely passing beside a staircase, or across its top or bottom, does not count.
 *
 * A point is "on stairs" when it is within a stair half-width of a steps edge, inside the flight
 * (not just at its top or bottom; consecutive steps edges form one flight) and no ordinary path is
 * closer.
 */
import type { NavGraph } from '../core/navgraph';

export const STEPS_KIND = 'steps';
/** Half the width of a staircase (m), either side of its edge. */
export const STAIR_HALF_WIDTH = 1.1;
/** How far (m) in from the top or bottom the stairs start to count (less on tiny flights). */
export const STAIR_END_MARGIN = 0.75;
/** Probe (m) ahead of the bike's centre: about where the front wheel is, plus a little. */
export const STEPS_LOOKAHEAD = 0.7;
/** Heading within acos(this) ≈ 66° of the flight counts as riding along it, not across it. */
const ALONG_MIN_COS = 0.4;
/** Well inside a flight (m from its ends, m from its centre line) any heading counts. */
const DEEP = 2;
const CENTRAL = 0.5;
/** A path must be at least this much farther than the stairs (m) for the stairs to win. */
const PATH_TIE = 0.1;
/** Probe spacing (m): finer than the shortest flight's countable stretch. */
const SAMPLE = 0.15;
/** Below this speed (m/s) the bike is standing: only where it stands counts. */
const STANDING = 0.05;

interface Stair {
  ax: number;
  az: number;
  /** Unit direction a → b and length. */
  ux: number;
  uz: number;
  length: number;
  /** Distance through the flight from each end of this edge to the flight's top or bottom. */
  fromA: number;
  fromB: number;
  margin: number;
}

const cache = new WeakMap<NavGraph, Stair[]>();

function stairsOf(graph: NavGraph): Stair[] {
  let stairs = cache.get(graph);
  if (stairs) return stairs;
  const isSteps = (e: number) => graph.kindNames[graph.edgeKind[e]!] === STEPS_KIND;
  const edges: number[] = [];
  for (let e = 0; e < graph.edgeCount; e++) if (isSteps(e)) edges.push(e);

  // Distance from each stair node to the nearest end of its flight: 0 where a path joins (or the
  // stairs just stop), otherwise measured through the neighbouring steps edges.
  const depth = new Map<number, number>();
  for (const e of edges) {
    for (const n of [graph.edgeA[e]!, graph.edgeB[e]!]) {
      let end = graph.degree(n) < 2;
      for (let p = graph.adjStart[n]!; p < graph.adjStart[n + 1]!; p++) {
        if (!isSteps(graph.adjEdge[p]!)) end = true;
      }
      depth.set(n, end ? 0 : Infinity);
    }
  }
  for (let changed = true; changed;) {
    changed = false;
    for (const e of edges) {
      const a = graph.edgeA[e]!;
      const b = graph.edgeB[e]!;
      const length = Math.hypot(graph.xs[b]! - graph.xs[a]!, graph.zs[b]! - graph.zs[a]!);
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const) {
        const d = depth.get(from)! + length;
        if (d < depth.get(to)! - 1e-9) {
          depth.set(to, d);
          changed = true;
        }
      }
    }
  }

  stairs = [];
  for (const e of edges) {
    const a = graph.edgeA[e]!;
    const b = graph.edgeB[e]!;
    const ax = graph.xs[a]!;
    const az = graph.zs[a]!;
    const dx = graph.xs[b]! - ax;
    const dz = graph.zs[b]! - az;
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) continue;
    const fromA = depth.get(a)!;
    const fromB = depth.get(b)!;
    const deepest = Math.min((length + fromA + fromB) / 2, length + Math.min(fromA, fromB));
    const margin = Math.min(STAIR_END_MARGIN, 0.6 * deepest);
    stairs.push({ ax, az, ux: dx / length, uz: dz / length, length, fromA, fromB, margin });
  }
  cache.set(graph, stairs);
  return stairs;
}

/**
 * True if (x, z) is on a staircase. With a `heading`, only counts when travelling that way would be
 * riding the stairs rather than crossing them.
 */
export function onStairs(graph: NavGraph, x: number, z: number, heading?: number): boolean {
  let best = Infinity;
  for (const s of stairsOf(graph)) {
    const rx = x - s.ax;
    const rz = z - s.az;
    const reach = s.length + STAIR_HALF_WIDTH;
    if (Math.abs(rx) > reach || Math.abs(rz) > reach) continue;
    const along = Math.min(s.length, Math.max(0, rx * s.ux + rz * s.uz));
    const distance = Math.hypot(rx - along * s.ux, rz - along * s.uz);
    if (distance > STAIR_HALF_WIDTH || distance >= best) continue;
    const inside = Math.min(along + s.fromA, s.length - along + s.fromB);
    if (inside < s.margin) continue;
    if (
      heading !== undefined &&
      Math.abs(Math.sin(heading) * s.ux + Math.cos(heading) * s.uz) < ALONG_MIN_COS &&
      !(inside >= DEEP && distance <= CENTRAL)
    ) {
      continue;
    }
    best = distance;
  }
  if (best === Infinity) return false;
  const path = graph.nearestPointOnEdge(x, z, {
    maxDistance: best + PATH_TIE,
    accept: (e) => graph.kindNames[graph.edgeKind[e]!] !== STEPS_KIND,
  });
  return path === null;
}

/**
 * True if the bike is riding onto stairs: the ground it has just covered (from `fromX, fromZ`) or is
 * about to reach, in its direction of travel (`speed` < 0 is backing up), is on a staircase.
 */
export function stairsAhead(
  graph: NavGraph,
  x: number,
  z: number,
  heading: number,
  speed = 1,
  fromX = x,
  fromZ = z,
): boolean {
  if (Math.abs(speed) < STANDING) return onStairs(graph, x, z);
  const travel = speed < 0 ? heading + Math.PI : heading;
  const covered = Math.hypot(x - fromX, z - fromZ);
  for (let d = SAMPLE; d < covered; d += SAMPLE) {
    const f = d / covered;
    if (onStairs(graph, fromX + (x - fromX) * f, fromZ + (z - fromZ) * f, travel)) return true;
  }
  const sin = Math.sin(travel);
  const cos = Math.cos(travel);
  for (let d = 0; d < STEPS_LOOKAHEAD + SAMPLE; d += SAMPLE) {
    const reach = Math.min(d, STEPS_LOOKAHEAD);
    if (onStairs(graph, x + sin * reach, z + cos * reach, travel)) return true;
  }
  return false;
}
