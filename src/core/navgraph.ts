/**
 * Walking network: compact adjacency structure + uniform-grid spatial index.
 *
 * Nodes and edges are addressed by integer index internally (typed arrays, CSR adjacency) so A*
 * stays fast on graphs of tens of thousands of nodes. String ids from the data are kept in `ids`.
 * Edges are undirected.
 */

import {
  parseNavGraph,
  type NavEdgeData,
  type NavGraphData,
  type NavNodeData,
  type ParseResult,
} from './data';

/** Id prefix of the nodes `expandEdgeCurves` inserts at the curve vertices of an edge. */
export const CURVE_NODE_PREFIX = '~';

/**
 * Splits every edge that has curve vertices (`pts`) into straight pieces, inserting a node at each
 * vertex (id `~<edge>.<k>`, appended after the data's own nodes so their indices do not change).
 * The edge's length is shared out in proportion to the pieces' straight lengths; heights are
 * interpolated. Without this, a route along a curved path would cut the chord (often straight
 * through a building).
 */
export function expandEdgeCurves(data: NavGraphData): NavGraphData {
  if (!data.edges.some((e) => e.pts && e.pts.length >= 2)) return data;
  const byId = new Map<string, NavNodeData>();
  for (const n of data.nodes) byId.set(n.id, n);
  const nodes: NavNodeData[] = [...data.nodes];
  const edges: NavEdgeData[] = [];
  data.edges.forEach((e, ei) => {
    const na = byId.get(e.a);
    const nb = byId.get(e.b);
    if (!e.pts || e.pts.length < 2 || !na || !nb) {
      edges.push(e);
      return;
    }
    const chain: NavNodeData[] = [na];
    for (let k = 0; k + 1 < e.pts.length; k += 2) {
      chain.push({ id: `${CURVE_NODE_PREFIX}${ei}.${k / 2}`, x: e.pts[k]!, z: e.pts[k + 1]! });
    }
    chain.push(nb);
    const seg: number[] = [];
    let total = 0;
    for (let i = 1; i < chain.length; i++) {
      const d = Math.hypot(chain[i]!.x - chain[i - 1]!.x, chain[i]!.z - chain[i - 1]!.z);
      seg.push(d);
      total += d;
    }
    const scale = total > 0 ? Math.max(1, e.length / total) : 1;
    let acc = 0;
    for (let i = 1; i < chain.length - 1; i++) {
      acc += seg[i - 1]!;
      const n = chain[i]!;
      if (na.y !== undefined && nb.y !== undefined) {
        const f = total > 0 ? acc / total : 0;
        n.y = na.y + f * (nb.y - na.y);
      }
      nodes.push(n);
    }
    for (let i = 1; i < chain.length; i++) {
      const piece: NavEdgeData = {
        a: chain[i - 1]!.id,
        b: chain[i]!.id,
        length: seg[i - 1]! * scale,
        kind: e.kind,
        stepFree: e.stepFree,
      };
      if (e.layer !== undefined) piece.layer = e.layer;
      if (piece.a !== piece.b && piece.length > 0) edges.push(piece);
      else if (piece.a !== piece.b) edges.push({ ...piece, length: 1e-6 });
    }
  });
  return { nodes, edges };
}

export interface NodeSnap {
  node: number;
  x: number;
  z: number;
  y?: number;
  /** Straight-line distance (m) from the query point to the node. */
  distance: number;
}

export interface EdgeSnap {
  edge: number;
  /** Endpoints of the edge (node indices); `t` runs from `a` (0) to `b` (1). */
  a: number;
  b: number;
  t: number;
  /** The projected point on the edge. */
  x: number;
  z: number;
  y?: number;
  /** Straight-line distance (m) from the query point to the projected point. */
  distance: number;
}

export interface NearestOptions {
  /** Ignore anything farther than this many metres (default: unlimited). */
  maxDistance?: number;
}

export interface NearestNodeOptions extends NearestOptions {
  accept?: (node: number) => boolean;
}

export interface NearestEdgeOptions extends NearestOptions {
  accept?: (edge: number) => boolean;
}

export interface BuildNavGraphOptions {
  /** Spatial-index cell size in metres (default 25). */
  cellSize?: number;
}

export class NavGraph {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly ids: readonly string[];
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  /** Ground heights, or null when the data does not provide them for every node. */
  readonly ys: Float64Array | null;

  readonly edgeA: Int32Array;
  readonly edgeB: Int32Array;
  readonly edgeLength: Float64Array;
  /** Index into `kindNames`. */
  readonly edgeKind: Uint16Array;
  readonly edgeStepFree: Uint8Array;
  readonly kindNames: readonly string[];

  /** CSR adjacency: neighbours of node n are `adjNode[adjStart[n] .. adjStart[n+1])`. */
  readonly adjStart: Int32Array;
  readonly adjNode: Int32Array;
  readonly adjEdge: Int32Array;

  /** Connected-component label per node, and the label of the biggest component. */
  readonly component: Int32Array;
  readonly largestComponent: number;

  private readonly idToIndex: Map<string, number>;
  private readonly cell: number;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly nodeCellStart: Int32Array;
  private readonly nodeCellItems: Int32Array;
  private readonly edgeCellStart: Int32Array;
  private readonly edgeCellItems: Int32Array;

  constructor(input: NavGraphData, options: BuildNavGraphOptions = {}) {
    const data = expandEdgeCurves(input);
    const n = data.nodes.length;
    const m = data.edges.length;
    this.nodeCount = n;

    const ids: string[] = new Array<string>(n);
    const xs = new Float64Array(n);
    const zs = new Float64Array(n);
    const ys = new Float64Array(n);
    let allY = n > 0;
    const idToIndex = new Map<string, number>();
    for (let i = 0; i < n; i++) {
      const nd = data.nodes[i]!;
      ids[i] = nd.id;
      xs[i] = nd.x;
      zs[i] = nd.z;
      if (nd.y === undefined) allY = false;
      else ys[i] = nd.y;
      idToIndex.set(nd.id, i);
    }
    this.ids = ids;
    this.xs = xs;
    this.zs = zs;
    this.ys = allY ? ys : null;
    this.idToIndex = idToIndex;

    // Edges. Anything referencing an unknown node is skipped (parseNavGraph already drops them).
    const kindNames: string[] = [];
    const kindIds = new Map<string, number>();
    const edgeA = new Int32Array(m);
    const edgeB = new Int32Array(m);
    const edgeLength = new Float64Array(m);
    const edgeKind = new Uint16Array(m);
    const edgeStepFree = new Uint8Array(m);
    const degree = new Int32Array(n + 1);
    let kept = 0;
    for (let i = 0; i < m; i++) {
      const e = data.edges[i]!;
      const a = idToIndex.get(e.a);
      const b = idToIndex.get(e.b);
      if (a === undefined || b === undefined || a === b) continue;
      let k = kindIds.get(e.kind);
      if (k === undefined) {
        k = kindNames.length;
        kindNames.push(e.kind);
        kindIds.set(e.kind, k);
      }
      edgeA[kept] = a;
      edgeB[kept] = b;
      edgeLength[kept] = e.length;
      edgeKind[kept] = k;
      edgeStepFree[kept] = e.stepFree ? 1 : 0;
      degree[a]!++;
      degree[b]!++;
      kept++;
    }
    this.edgeCount = kept;
    this.edgeA = edgeA.subarray(0, kept);
    this.edgeB = edgeB.subarray(0, kept);
    this.edgeLength = edgeLength.subarray(0, kept);
    this.edgeKind = edgeKind.subarray(0, kept);
    this.edgeStepFree = edgeStepFree.subarray(0, kept);
    this.kindNames = kindNames;

    // CSR adjacency
    const adjStart = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) adjStart[i + 1] = adjStart[i]! + degree[i]!;
    const fill = adjStart.slice(0, n);
    const adjNode = new Int32Array(kept * 2);
    const adjEdge = new Int32Array(kept * 2);
    for (let e = 0; e < kept; e++) {
      const a = this.edgeA[e]!;
      const b = this.edgeB[e]!;
      let p = fill[a]!++;
      adjNode[p] = b;
      adjEdge[p] = e;
      p = fill[b]!++;
      adjNode[p] = a;
      adjEdge[p] = e;
    }
    this.adjStart = adjStart;
    this.adjNode = adjNode;
    this.adjEdge = adjEdge;

    // Connected components (iterative flood fill)
    const component = new Int32Array(n).fill(-1);
    const stack = new Int32Array(n);
    let comps = 0;
    let best = -1;
    let bestSize = 0;
    for (let s = 0; s < n; s++) {
      if (component[s] !== -1) continue;
      let sp = 0;
      let size = 0;
      stack[sp++] = s;
      component[s] = comps;
      while (sp > 0) {
        const u = stack[--sp]!;
        size++;
        for (let p = adjStart[u]!; p < adjStart[u + 1]!; p++) {
          const v = adjNode[p]!;
          if (component[v] === -1) {
            component[v] = comps;
            stack[sp++] = v;
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        best = comps;
      }
      comps++;
    }
    this.component = component;
    this.largestComponent = best;

    // Spatial grid
    this.cell = options.cellSize ?? 25;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, xs[i]!);
      maxX = Math.max(maxX, xs[i]!);
      minZ = Math.min(minZ, zs[i]!);
      maxZ = Math.max(maxZ, zs[i]!);
    }
    if (n === 0) minX = minZ = maxX = maxZ = 0;
    this.minX = minX;
    this.minZ = minZ;
    this.gridW = Math.floor((maxX - minX) / this.cell) + 1;
    this.gridH = Math.floor((maxZ - minZ) / this.cell) + 1;
    const cells = this.gridW * this.gridH;

    // nodes -> cells
    const nodeCell = new Int32Array(n);
    const nodeCount = new Int32Array(cells + 1);
    for (let i = 0; i < n; i++) {
      const c = this.cellOf(xs[i]!, zs[i]!);
      nodeCell[i] = c;
      nodeCount[c + 1]!++;
    }
    for (let c = 0; c < cells; c++) nodeCount[c + 1]! += nodeCount[c]!;
    const nodeItems = new Int32Array(n);
    const nodeFill = nodeCount.slice(0, cells);
    for (let i = 0; i < n; i++) nodeItems[nodeFill[nodeCell[i]!]!++] = i;
    this.nodeCellStart = nodeCount;
    this.nodeCellItems = nodeItems;

    // edges -> every cell the segment passes through (two passes: count, then fill)
    const edgeCount = new Int32Array(cells + 1);
    for (let e = 0; e < kept; e++) {
      this.traverse(this.edgeA[e]!, this.edgeB[e]!, (c) => {
        edgeCount[c + 1]!++;
      });
    }
    for (let c = 0; c < cells; c++) edgeCount[c + 1]! += edgeCount[c]!;
    const edgeItems = new Int32Array(edgeCount[cells]!);
    const edgeFill = edgeCount.slice(0, cells);
    for (let e = 0; e < kept; e++) {
      this.traverse(this.edgeA[e]!, this.edgeB[e]!, (c) => {
        edgeItems[edgeFill[c]!++] = e;
      });
    }
    this.edgeCellStart = edgeCount;
    this.edgeCellItems = edgeItems;
  }

  /** Index for a data id, or undefined. */
  indexOf(id: string): number | undefined {
    return this.idToIndex.get(id);
  }

  /** Neighbour count of a node. */
  degree(node: number): number {
    return this.adjStart[node + 1]! - this.adjStart[node]!;
  }

  /** The node nearest to (x, z), or null when the graph is empty or nothing is within range. */
  nearestNode(x: number, z: number, options: NearestNodeOptions = {}): NodeSnap | null {
    const { accept } = options;
    let best = -1;
    let bestD2 = Infinity;
    const maxD = options.maxDistance ?? Infinity;
    this.searchRings(
      x,
      z,
      maxD,
      () => Math.sqrt(bestD2),
      (c) => {
        for (let p = this.nodeCellStart[c]!; p < this.nodeCellStart[c + 1]!; p++) {
          const i = this.nodeCellItems[p]!;
          if (accept && !accept(i)) continue;
          const dx = this.xs[i]! - x;
          const dz = this.zs[i]! - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = i;
          }
        }
      },
    );
    if (best < 0 || Math.sqrt(bestD2) > maxD) return null;
    const snap: NodeSnap = {
      node: best,
      x: this.xs[best]!,
      z: this.zs[best]!,
      distance: Math.sqrt(bestD2),
    };
    if (this.ys) snap.y = this.ys[best]!;
    return snap;
  }

  /**
   * Projects (x, z) onto the closest edge, so routes can start or end mid-path.
   * Returns null when the graph has no edges or nothing is within `maxDistance`.
   */
  nearestPointOnEdge(x: number, z: number, options: NearestEdgeOptions = {}): EdgeSnap | null {
    const { accept } = options;
    let best = -1;
    let bestD2 = Infinity;
    let bestT = 0;
    const maxD = options.maxDistance ?? Infinity;
    this.searchRings(
      x,
      z,
      maxD,
      () => Math.sqrt(bestD2),
      (c) => {
        for (let p = this.edgeCellStart[c]!; p < this.edgeCellStart[c + 1]!; p++) {
          const e = this.edgeCellItems[p]!;
          const a = this.edgeA[e]!;
          const b = this.edgeB[e]!;
          const ax = this.xs[a]!;
          const az = this.zs[a]!;
          const dx = this.xs[b]! - ax;
          const dz = this.zs[b]! - az;
          const len2 = dx * dx + dz * dz;
          let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + t * dx - x;
          const pz = az + t * dz - z;
          const d2 = px * px + pz * pz;
          if (d2 < bestD2 && (!accept || accept(e))) {
            bestD2 = d2;
            best = e;
            bestT = t;
          }
        }
      },
    );
    if (best < 0 || Math.sqrt(bestD2) > maxD) return null;
    return this.edgePoint(best, bestT, Math.sqrt(bestD2));
  }

  /** Point at parameter t along edge e (a -> b), with interpolated height when available. */
  edgePoint(edge: number, t: number, distance = 0): EdgeSnap {
    const a = this.edgeA[edge]!;
    const b = this.edgeB[edge]!;
    const snap: EdgeSnap = {
      edge,
      a,
      b,
      t,
      x: this.xs[a]! + t * (this.xs[b]! - this.xs[a]!),
      z: this.zs[a]! + t * (this.zs[b]! - this.zs[a]!),
      distance,
    };
    if (this.ys) snap.y = this.ys[a]! + t * (this.ys[b]! - this.ys[a]!);
    return snap;
  }

  // -- spatial grid internals ------------------------------------------------------------------

  private cellOf(x: number, z: number): number {
    const cx = Math.min(this.gridW - 1, Math.max(0, Math.floor((x - this.minX) / this.cell)));
    const cz = Math.min(this.gridH - 1, Math.max(0, Math.floor((z - this.minZ) / this.cell)));
    return cz * this.gridW + cx;
  }

  /** Calls fn(cellIndex) for every grid cell the segment between two nodes passes through. */
  private traverse(a: number, b: number, fn: (cell: number) => void): void {
    const { cell, minX, minZ, gridW, gridH } = this;
    const x0 = this.xs[a]!;
    const z0 = this.zs[a]!;
    const dx = this.xs[b]! - x0;
    const dz = this.zs[b]! - z0;
    let cx = Math.min(gridW - 1, Math.floor((x0 - minX) / cell));
    let cz = Math.min(gridH - 1, Math.floor((z0 - minZ) / cell));
    const ex = Math.min(gridW - 1, Math.floor((x0 + dx - minX) / cell));
    const ez = Math.min(gridH - 1, Math.floor((z0 + dz - minZ) / cell));
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? cell / Math.abs(dx) : Infinity;
    const tDeltaZ = dz !== 0 ? cell / Math.abs(dz) : Infinity;
    let tMaxX =
      dx > 0
        ? (minX + (cx + 1) * cell - x0) / dx
        : dx < 0
          ? (minX + cx * cell - x0) / dx
          : Infinity;
    let tMaxZ =
      dz > 0
        ? (minZ + (cz + 1) * cell - z0) / dz
        : dz < 0
          ? (minZ + cz * cell - z0) / dz
          : Infinity;
    // Hard bound guards against floating-point stalls.
    let guard = Math.abs(ex - cx) + Math.abs(ez - cz) + 2;
    for (;;) {
      fn(cz * gridW + cx);
      if ((cx === ex && cz === ez) || --guard <= 0) break;
      if (cx !== ex && (cz === ez || tMaxX < tMaxZ)) {
        cx += stepX;
        tMaxX += tDeltaX;
      } else {
        cz += stepZ;
        tMaxZ += tDeltaZ;
      }
    }
  }

  /**
   * Visits grid cells in expanding square rings around (x, z) until the best distance found so far
   * (`bestDistance()`) can no longer be beaten by an unvisited ring, or `maxDistance` is exceeded.
   */
  private searchRings(
    x: number,
    z: number,
    maxDistance: number,
    bestDistance: () => number,
    visit: (cell: number) => void,
  ): void {
    const { cell, gridW, gridH } = this;
    if (this.nodeCount === 0) return;
    const cx = Math.floor((x - this.minX) / cell);
    const cz = Math.floor((z - this.minZ) / cell);
    const maxRing = Math.max(
      Math.abs(cx),
      Math.abs(cx - (gridW - 1)),
      Math.abs(cz),
      Math.abs(cz - (gridH - 1)),
    );
    for (let r = 0; r <= maxRing; r++) {
      // Everything in ring r is at least (r - 1) * cell away; skip once beyond the caller's range.
      if (Math.max(0, r - 1) * cell > maxDistance) break;
      for (let rz = cz - r; rz <= cz + r; rz++) {
        if (rz < 0 || rz >= gridH) continue;
        if (rz === cz - r || rz === cz + r) {
          const from = Math.max(0, cx - r);
          const to = Math.min(gridW - 1, cx + r);
          for (let rx = from; rx <= to; rx++) visit(rz * gridW + rx);
        } else {
          if (cx - r >= 0 && cx - r < gridW) visit(rz * gridW + (cx - r));
          if (cx + r >= 0 && cx + r < gridW) visit(rz * gridW + (cx + r));
        }
      }
      // After ring r, any unvisited cell is at least r * cell away.
      if (bestDistance() <= r * cell) break;
    }
  }
}

/** Builds a graph from already-normalized data. */
export function buildNavGraph(data: NavGraphData, options?: BuildNavGraphOptions): NavGraph {
  return new NavGraph(data, options);
}

/** Parses raw JSON (as loaded from `public/data/navgraph.json`) into a graph. */
export function loadNavGraph(raw: unknown, options?: BuildNavGraphOptions): ParseResult<NavGraph> {
  const parsed = parseNavGraph(raw);
  return { data: buildNavGraph(parsed.data, options), warnings: parsed.warnings };
}
