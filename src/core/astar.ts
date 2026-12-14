/**
 * A* over a NavGraph (Euclidean heuristic, binary heap).
 *
 * Two layers:
 *  - `astar()`: low level. Multiple weighted start anchors and goal anchors, so a route can begin or
 *    end part-way along an edge (see `route.ts`). Returns node/edge index paths.
 *  - `findPath()`: node-to-node convenience wrapper returning a polyline, length and edge kinds.
 *
 * Costs are `edge length x kind multiplier`. A multiplier of `Infinity` forbids the kind.
 */

import { MinHeap } from './heap';
import type { NavGraph } from './navgraph';

/** A point on a path: [x, z] or [x, z, y] when the graph has heights. */
export type PathPoint = [x: number, z: number, y?: number];

/** Default cost multipliers: prefer footways, tolerate the rest slightly less. */
export const DEFAULT_KIND_COST: Readonly<Record<string, number>> = {
  footway: 1,
  connector: 1,
  path: 1,
  sidewalk: 1,
  pedestrian: 1,
  plaza: 1.05,
  crossing: 1.1,
  cycleway: 1.15,
  steps: 1.3,
  service: 1.25,
  road: 1.4,
};

/** Multiplier for kinds missing from the table. */
export const DEFAULT_UNKNOWN_KIND_COST = 1.25;

export interface AStarOptions {
  /** Step-free routing: steps (and edges flagged `stepFree: false`) cannot be used. */
  avoidSteps?: boolean;
  /** Overrides/additions to `DEFAULT_KIND_COST`, keyed by edge kind. Values should be >= 1. */
  kindCost?: Readonly<Record<string, number>>;
}

export interface Anchor {
  node: number;
  /** Extra cost already paid (start) or still to pay (goal) outside the graph, in cost units. */
  cost: number;
}

export interface AStarResult {
  /** Node indices from start to goal (at least one). */
  nodes: number[];
  /** Edge indices; `edges[i]` joins `nodes[i]` and `nodes[i + 1]`. */
  edges: number[];
  /** Total cost including anchor costs. */
  cost: number;
  /** Index into the `starts` / `goals` arrays that was used. */
  startIndex: number;
  goalIndex: number;
}

/**
 * Per-edge traversal cost (Infinity = forbidden) for the given options.
 * Exposed so callers can price partial edges consistently with `astar()`.
 */
export function edgeCostTable(graph: NavGraph, options: AStarOptions = {}): Float64Array {
  const table = { ...DEFAULT_KIND_COST, ...options.kindCost };
  const perKind = graph.kindNames.map((k) => {
    const mult = table[k] ?? DEFAULT_UNKNOWN_KIND_COST;
    return options.avoidSteps && k === 'steps' ? Infinity : mult;
  });
  const out = new Float64Array(graph.edgeCount);
  for (let e = 0; e < graph.edgeCount; e++) {
    out[e] =
      options.avoidSteps && graph.edgeStepFree[e] === 0
        ? Infinity
        : graph.edgeLength[e]! * perKind[graph.edgeKind[e]!]!;
  }
  return out;
}

/** Smallest multiplier that could apply to any edge; scales the heuristic so it stays admissible. */
function heuristicScale(graph: NavGraph, options: AStarOptions): number {
  const table = { ...DEFAULT_KIND_COST, ...options.kindCost };
  let min = 1;
  for (const k of graph.kindNames) {
    const m = table[k] ?? DEFAULT_UNKNOWN_KIND_COST;
    if (Number.isFinite(m) && m < min) min = m;
  }
  return Math.max(min, 0);
}

/**
 * Cheapest path from any start anchor to any goal anchor (anchor costs included).
 * Returns null when no goal is reachable.
 */
export function astar(
  graph: NavGraph,
  starts: readonly Anchor[],
  goals: readonly Anchor[],
  options: AStarOptions = {},
  costs: Float64Array = edgeCostTable(graph, options),
): AStarResult | null {
  const n = graph.nodeCount;
  if (starts.length === 0 || goals.length === 0 || n === 0) return null;
  const scale = heuristicScale(graph, options);
  const { xs, zs, adjStart, adjNode, adjEdge } = graph;

  // Cheapest goal anchor per node.
  const goalCost = new Float64Array(n).fill(Infinity);
  const goalIdx = new Int32Array(n).fill(-1);
  for (let i = 0; i < goals.length; i++) {
    const g = goals[i]!;
    if (g.cost < goalCost[g.node]!) {
      goalCost[g.node] = g.cost;
      goalIdx[g.node] = i;
    }
  }
  const goalNodes: number[] = [];
  for (const g of goals)
    if (goalIdx[g.node]! >= 0 && !goalNodes.includes(g.node)) goalNodes.push(g.node);
  const gx = goalNodes.map((i) => xs[i]!);
  const gz = goalNodes.map((i) => zs[i]!);
  const gc = goalNodes.map((i) => goalCost[i]!);
  const nGoals = goalNodes.length;

  const h = (u: number): number => {
    const ux = xs[u]!;
    const uz = zs[u]!;
    let best = Infinity;
    for (let k = 0; k < nGoals; k++) {
      const v = Math.hypot(gx[k]! - ux, gz[k]! - uz) * scale + gc[k]!;
      if (v < best) best = v;
    }
    return best;
  };

  const g = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const startIdx = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap = new MinHeap(256);

  for (let i = 0; i < starts.length; i++) {
    const s = starts[i]!;
    if (s.cost < g[s.node]!) {
      g[s.node] = s.cost;
      startIdx[s.node] = i;
      heap.push(s.node, s.cost + h(s.node));
    }
  }

  let bestTotal = Infinity;
  let bestNode = -1;
  while (heap.size > 0) {
    if (heap.peekPriority() >= bestTotal) break;
    const u = heap.pop();
    if (closed[u]) continue;
    closed[u] = 1;
    const gu = g[u]!;
    if (goalIdx[u]! >= 0) {
      const total = gu + goalCost[u]!;
      if (total < bestTotal) {
        bestTotal = total;
        bestNode = u;
      }
    }
    for (let p = adjStart[u]!; p < adjStart[u + 1]!; p++) {
      const v = adjNode[p]!;
      if (closed[v]) continue;
      const c = costs[adjEdge[p]!]!;
      if (c === Infinity) continue;
      const gv = gu + c;
      if (gv < g[v]!) {
        g[v] = gv;
        prevEdge[v] = adjEdge[p]!;
        heap.push(v, gv + h(v));
      }
    }
  }

  if (bestNode < 0) return null;

  const nodes: number[] = [bestNode];
  const edges: number[] = [];
  let cur = bestNode;
  while (prevEdge[cur]! >= 0) {
    const e = prevEdge[cur]!;
    edges.push(e);
    cur = graph.edgeA[e] === cur ? graph.edgeB[e]! : graph.edgeA[e]!;
    nodes.push(cur);
  }
  nodes.reverse();
  edges.reverse();
  return {
    nodes,
    edges,
    cost: bestTotal,
    startIndex: startIdx[cur]!,
    goalIndex: goalIdx[bestNode]!,
  };
}

export interface PathResult {
  found: boolean;
  /** Polyline following the graph nodes; empty when not found. */
  polyline: PathPoint[];
  /** Walking length in metres (sum of edge lengths); 0 when not found. */
  length: number;
  /** Weighted cost used by the search; Infinity when not found. */
  cost: number;
  /** Edge kind of every polyline segment (`polyline.length - 1` entries). */
  edgeKinds: string[];
  nodes: number[];
  edges: number[];
}

const NOT_FOUND: Readonly<PathResult> = {
  found: false,
  polyline: [],
  length: 0,
  cost: Infinity,
  edgeKinds: [],
  nodes: [],
  edges: [],
};

export function nodePoint(graph: NavGraph, node: number): PathPoint {
  return graph.ys
    ? [graph.xs[node]!, graph.zs[node]!, graph.ys[node]!]
    : [graph.xs[node]!, graph.zs[node]!];
}

/** Shortest path between two nodes (indices or data ids). */
export function findPath(
  graph: NavGraph,
  from: number | string,
  to: number | string,
  options: AStarOptions = {},
): PathResult {
  const a = typeof from === 'string' ? graph.indexOf(from) : from;
  const b = typeof to === 'string' ? graph.indexOf(to) : to;
  if (
    a === undefined ||
    b === undefined ||
    a < 0 ||
    b < 0 ||
    a >= graph.nodeCount ||
    b >= graph.nodeCount
  ) {
    return { ...NOT_FOUND };
  }
  const r = astar(graph, [{ node: a, cost: 0 }], [{ node: b, cost: 0 }], options);
  if (!r) return { ...NOT_FOUND };
  let length = 0;
  for (const e of r.edges) length += graph.edgeLength[e]!;
  return {
    found: true,
    polyline: r.nodes.map((nd) => nodePoint(graph, nd)),
    length,
    cost: r.cost,
    edgeKinds: r.edges.map((e) => graph.kindNames[graph.edgeKind[e]!]!),
    nodes: r.nodes,
    edges: r.edges,
  };
}
