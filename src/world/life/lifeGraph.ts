/**
 * A walkable/drivable graph for ambient life, built from `navgraph.json`: each edge keeps its full
 * polyline (so agents follow curves), and a `Walker` is a position along that graph that picks a
 * random next edge at every node. Pure logic, no three.js.
 */

export interface LifeEdge {
  a: number;
  b: number;
  kind: string;
  /** Polyline from node a to node b: [x0, z0, x1, z1, ...] (endpoints included). */
  pts: number[];
  /** Cumulative length at each polyline vertex (cum[0] = 0). */
  cum: number[];
  length: number;
  /** Midpoint (for density weighting). */
  mx: number;
  mz: number;
}

export interface LifeGraph {
  edges: LifeEdge[];
  /** Edge indices touching each node (indexed by node index). */
  adj: number[][];
  /** Relative preference for choosing an edge at a junction (default 1). */
  weights: number[];
}

export interface BuildOptions {
  /** Edge kinds to keep. */
  kinds: ReadonlySet<string>;
  /** Edges with any sample point for which this is true are dropped (e.g. inside a building). */
  blocked?: (x: number, z: number) => boolean;
  /** Spacing (m) of the `blocked` samples along an edge. Default 3. */
  sampleSpacing?: number;
  /** Edges shorter than this are dropped. Default 0.5. */
  minLength?: number;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/** Builds the graph from the raw navgraph JSON; tolerant of missing/bad entries. */
export function buildLifeGraph(raw: unknown, opts: BuildOptions): LifeGraph {
  const graph: LifeGraph = { edges: [], adj: [], weights: [] };
  if (!isRec(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return graph;
  const index = new Map<string, number>();
  const pos: { x: number; z: number }[] = [];
  raw.nodes.forEach((n, i) => {
    if (!isRec(n)) return;
    const x = num(n.x);
    const z = num(n.z);
    if (x === undefined || z === undefined) return;
    index.set(String(n.id ?? i), pos.length);
    pos.push({ x, z });
    graph.adj.push([]);
  });
  const spacing = opts.sampleSpacing ?? 3;
  const minLength = opts.minLength ?? 0.5;
  for (const e of raw.edges) {
    if (!isRec(e) || typeof e.kind !== 'string' || !opts.kinds.has(e.kind)) continue;
    if ((num(e.layer) ?? 0) !== 0) continue; // tunnels and bridges
    const a = index.get(String(e.a));
    const b = index.get(String(e.b));
    if (a === undefined || b === undefined || a === b) continue;
    const pts = [pos[a]!.x, pos[a]!.z];
    if (Array.isArray(e.pts)) {
      for (let i = 0; i + 1 < e.pts.length; i += 2) {
        const x = num(e.pts[i]);
        const z = num(e.pts[i + 1]);
        if (x !== undefined && z !== undefined) pts.push(x, z);
      }
    }
    pts.push(pos[b]!.x, pos[b]!.z);
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) {
      cum.push(cum[cum.length - 1]! + Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!));
    }
    const length = cum[cum.length - 1]!;
    if (length < minLength) continue;
    const edge: LifeEdge = { a, b, kind: e.kind, pts, cum, length, mx: 0, mz: 0 };
    if (opts.blocked && edgeBlocked(edge, opts.blocked, spacing)) continue;
    const mid = pointAtDistance(edge, length / 2);
    edge.mx = mid.x;
    edge.mz = mid.z;
    const id = graph.edges.length;
    graph.edges.push(edge);
    graph.weights.push(1);
    graph.adj[a]!.push(id);
    graph.adj[b]!.push(id);
  }
  return graph;
}

function edgeBlocked(
  edge: LifeEdge,
  blocked: (x: number, z: number) => boolean,
  spacing: number,
): boolean {
  const n = Math.max(1, Math.ceil(edge.length / spacing));
  for (let i = 0; i <= n; i++) {
    const p = pointAtDistance(edge, (edge.length * i) / n);
    if (blocked(p.x, p.z)) return true;
  }
  return false;
}

export interface PointDir {
  x: number;
  z: number;
  /** Unit direction of the polyline at this point (a → b). */
  dx: number;
  dz: number;
}

/** Position and direction at distance `d` (clamped) along the edge, from its node a. */
export function pointAtDistance(edge: LifeEdge, d: number, out?: PointDir): PointDir {
  const o = out ?? { x: 0, z: 0, dx: 0, dz: 1 };
  const { pts, cum } = edge;
  const dist = Math.min(edge.length, Math.max(0, d));
  let i = 1;
  while (i < cum.length - 1 && cum[i]! < dist) i++;
  const seg = cum[i]! - cum[i - 1]!;
  const t = seg > 1e-9 ? (dist - cum[i - 1]!) / seg : 0;
  const x0 = pts[(i - 1) * 2]!;
  const z0 = pts[(i - 1) * 2 + 1]!;
  const x1 = pts[i * 2]!;
  const z1 = pts[i * 2 + 1]!;
  o.x = x0 + (x1 - x0) * t;
  o.z = z0 + (z1 - z0) * t;
  if (seg > 1e-9) {
    o.dx = (x1 - x0) / seg;
    o.dz = (z1 - z0) / seg;
  }
  return o;
}

/** An agent's place on the graph. `s` is the distance travelled along the edge in its direction. */
export interface Walker {
  edge: number;
  /** True when travelling from node a to node b. */
  fwd: boolean;
  s: number;
}

/**
 * Moves the walker `ds` metres. At the end of an edge it picks another edge at that node, weighted
 * by `graph.weights`; at a dead end it turns around. Overshoot carries into the next edge.
 */
export function advanceWalker(graph: LifeGraph, w: Walker, ds: number, rng: () => number): void {
  w.s += ds;
  for (let guard = 0; guard < 16; guard++) {
    const edge = graph.edges[w.edge]!;
    if (w.s < edge.length) return;
    w.s -= edge.length;
    const node = w.fwd ? edge.b : edge.a;
    const choices = graph.adj[node]!.filter((e) => e !== w.edge);
    if (choices.length === 0) {
      w.fwd = !w.fwd; // dead end: turn around
      continue;
    }
    let total = 0;
    for (const e of choices) total += graph.weights[e]!;
    let r = rng() * total;
    let pick = choices[choices.length - 1]!;
    for (const e of choices) {
      r -= graph.weights[e]!;
      if (r <= 0) {
        pick = e;
        break;
      }
    }
    w.edge = pick;
    w.fwd = graph.edges[pick]!.a === node;
  }
  w.s = 0;
}

/** Position and direction of travel of a walker. */
export function sampleWalker(graph: LifeGraph, w: Walker, out?: PointDir): PointDir {
  const edge = graph.edges[w.edge]!;
  const d = w.fwd ? w.s : edge.length - w.s;
  const p = pointAtDistance(edge, d, out);
  if (!w.fwd) {
    p.dx = -p.dx;
    p.dz = -p.dz;
  }
  return p;
}
