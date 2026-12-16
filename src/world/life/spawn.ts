/** Where and how many: density hotspots, weighted spawning, day/night counts, flock sites. */
import type { LifeGraph, Walker } from './lifeGraph';

export interface Hotspot {
  x: number;
  z: number;
  /** Rough radius (m) of the busy area. */
  radius: number;
}

/** Busy places, found by building name. */
const HOTSPOT_NAMES = [/vari hall/i, /york lanes/i, /central square/i];

export function findHotspots(
  buildings: readonly { name: string; centroid: { x: number; z: number } }[],
  radius = 140,
): Hotspot[] {
  const out: Hotspot[] = [];
  for (const re of HOTSPOT_NAMES) {
    const b = buildings.find((x) => re.test(x.name));
    if (b) out.push({ x: b.centroid.x, z: b.centroid.z, radius });
  }
  if (out.length === 0) out.push({ x: 0, z: 0, radius });
  return out;
}

/** Relative crowd density at a point: a floor everywhere, much more near the hotspots. */
export function densityAt(
  x: number,
  z: number,
  hotspots: readonly Hotspot[],
  floor = 0.12,
): number {
  let d = floor;
  for (const h of hotspots) {
    const s = h.radius * 0.6;
    d += Math.exp(-((x - h.x) ** 2 + (z - h.z) ** 2) / (2 * s * s));
  }
  return d;
}

/** Sets the graph's junction weights from the crowd density (walkers drift toward busy areas). */
export function applyDensityWeights(graph: LifeGraph, hotspots: readonly Hotspot[]): void {
  graph.weights = graph.edges.map((e) => densityAt(e.mx, e.mz, hotspots));
}

/** Random start positions: edges are chosen by length × density, then a random point on each. */
export function pickSpawns(graph: LifeGraph, count: number, rng: () => number): Walker[] {
  const out: Walker[] = [];
  if (graph.edges.length === 0) return out;
  const cum: number[] = [];
  let total = 0;
  graph.edges.forEach((e, i) => {
    total += e.length * graph.weights[i]!;
    cum.push(total);
  });
  for (let n = 0; n < count; n++) {
    const r = rng() * total;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! < r) lo = mid + 1;
      else hi = mid;
    }
    const e = graph.edges[lo]!;
    out.push({ edge: lo, fwd: rng() < 0.5, s: rng() * e.length });
  }
  return out;
}

/** How many of `max` pedestrians are out: all by day, a quarter at full night (`glow` 0…1). */
export function pedestrianCount(max: number, glow: number): number {
  const g = Math.min(1, Math.max(0, glow));
  return Math.round(max * (1 - 0.75 * g));
}

export interface FlockSite {
  x: number;
  z: number;
}

/**
 * Open spots for bird flocks: random points near the campus centre with no building within
 * `clearance` metres, spread out from one another.
 */
export function pickFlockSites(
  count: number,
  rng: () => number,
  isOpen: (x: number, z: number) => boolean,
  opts: { radius?: number; clearance?: number; minSeparation?: number } = {},
): FlockSite[] {
  const radius = opts.radius ?? 650;
  const clearance = opts.clearance ?? 25;
  const minSep = opts.minSeparation ?? 160;
  const out: FlockSite[] = [];
  const probe = [
    [0, 0],
    [clearance, 0],
    [-clearance, 0],
    [0, clearance],
    [0, -clearance],
  ] as const;
  for (let tries = 0; tries < 600 && out.length < count; tries++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * radius;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!probe.every(([dx, dz]) => isOpen(x + dx, z + dz))) continue;
    if (out.some((s) => Math.hypot(s.x - x, s.z - z) < minSep)) continue;
    out.push({ x, z });
  }
  return out;
}
