/**
 * Makes the walking network match the 3D world: the world has no interiors and its walls are solid,
 * so any navgraph edge that runs through a solid building footprint (OSM indoor corridors, passages
 * mapped through a building, paths that cut a corner) would lead the player into a wall.
 *
 *  1. Curved edges are split at their curve points, so each piece is a straight segment.
 *  2. Pieces running more than `minDepth` inside a solid footprint (see `walkable.ts`) are removed.
 *  3. Pieces of the network cut off by step 2 are joined back to the main network by short straight
 *     `connector` links that stay outside every footprint; what still cannot be joined is dropped.
 *  4. Every building entrance whose node was dropped is snapped again to the main network by a clear
 *     straight link (a new entrance node + `connector`), so doors stay reachable from outside.
 *  5. Straight pieces are merged back into curved edges (`pts`) and the nodes renumbered.
 *
 * Pure: operates on the JSON shapes of `navgraph.json` / `buildings.json` (docs/DATA_FORMAT.md).
 */
import type { SolidIndex } from './walkable';

export interface RawNavNode {
  id: number;
  x: number;
  z: number;
  y?: number;
  /** Building id for entrance nodes. */
  b?: string;
}

export interface RawNavEdge {
  a: number;
  b: number;
  length: number;
  kind: string;
  stepFree: boolean;
  layer?: number;
  pts?: number[];
}

export interface RawNavGraph {
  version?: number;
  frame?: unknown;
  nodes: RawNavNode[];
  edges: RawNavEdge[];
  [key: string]: unknown;
}

/** A building entrance as stored in `buildings.json` (only the fields used here). */
export interface RawEntrance {
  x: number;
  z: number;
  type?: string;
  node?: number;
  [key: string]: unknown;
}

export interface RawBuildingEntrances {
  id: string;
  entrances: RawEntrance[];
  /** Outer ring, used to add a door when none of the building's doors can be reached. */
  outline?: [number, number][];
}

export interface CleanOptions {
  /** A piece is blocked when it runs deeper than this (m) inside a footprint... (default 0.5) */
  minDepth?: number;
  /** ...for more than this many metres (default 0.25). */
  maxInside?: number;
  /** Longest link (m) used to join a cut-off piece of network back (default 25). */
  maxLink?: number;
  /** Longest link (m) from a door to the network (default 80, as in the pipeline). */
  maxEntranceLink?: number;
  /** Cut-off pieces shorter than this in total (m) and without an entrance are just dropped (default 15). */
  minFragment?: number;
  /** Longest gap link (m) across open ground; 0 disables them (default 25). */
  gapLink?: number;
  /** A gap link keeps at least this far (m) from every wall (default 0.8). */
  gapClearance?: number;
  /** A gap link is added only when the network way round is longer than both `gapDetour` × its
   * length and its length + `gapExtra` m (defaults 3 and 40). */
  gapDetour?: number;
  gapExtra?: number;
  /**
   * A gap link climbing more than this fraction of its length (|Δh| / length) is not added: it would
   * be a steep bank marked step-free (default 0.12, i.e. 12 %).
   */
  gapMaxGrade?: number;
  /** A re-snapped door's link keeps at least this far (m) from every wall after its first metre,
   * when such a link exists (default 0.6), so the player does not walk along the wall. */
  doorClearance?: number;
  /** Ground height, used for gap-link grades when a node has no `y`. */
  ground?: (x: number, z: number) => number;
}

export interface CleanReport {
  removedPieces: number;
  removedLength: number;
  links: number;
  droppedFragments: number;
  droppedLength: number;
  resnappedEntrances: number;
  unreachableEntrances: number;
  /** Doors added (`synthetic`) to buildings whose every door became unreachable. */
  syntheticDoors: number;
  /** Straight links added across open ground to avoid long detours (step 3b). */
  gapLinks: number;
  nodesBefore: number;
  nodesAfter: number;
  edgesBefore: number;
  edgesAfter: number;
}

interface WNode {
  x: number;
  z: number;
  y?: number;
  b?: string;
  /** Inserted at a curve point (may be merged back into `pts`). */
  curve: boolean;
  /** Original node id (for entrance bookkeeping). */
  orig?: number;
}

interface WEdge {
  a: number;
  b: number;
  length: number;
  kind: string;
  stepFree: boolean;
  layer?: number;
  /** Original edge index; pieces with the same origin may be merged back together. */
  origin: number;
  alive: boolean;
}

const ENTRANCE_NO_NODE = new Set(['emergency', 'exit']);

export function cleanNavGraph(
  nav: RawNavGraph,
  buildings: RawBuildingEntrances[],
  solids: SolidIndex,
  options: CleanOptions = {},
): { nav: RawNavGraph; report: CleanReport } {
  const minDepth = options.minDepth ?? 0.5;
  const maxInside = options.maxInside ?? 0.25;
  const maxLink = options.maxLink ?? 25;
  const maxEntranceLink = options.maxEntranceLink ?? 80;
  const minFragment = options.minFragment ?? 15;
  const gapLink = options.gapLink ?? 25;
  const gapClearance = options.gapClearance ?? 0.8;
  const gapDetour = options.gapDetour ?? 3;
  const gapExtra = options.gapExtra ?? 40;
  const gapMaxGrade = options.gapMaxGrade ?? 0.12;
  const doorClearance = options.doorClearance ?? 0.6;
  const ground = options.ground;

  // -- 1. straight pieces ----------------------------------------------------------------------
  const nodes: WNode[] = nav.nodes.map((n) => ({
    x: n.x,
    z: n.z,
    ...(n.y !== undefined ? { y: n.y } : {}),
    ...(n.b !== undefined ? { b: n.b } : {}),
    curve: false,
    orig: n.id,
  }));
  const edges: WEdge[] = [];
  nav.edges.forEach((e, ei) => {
    const chain = [e.a];
    const na = nodes[e.a]!;
    const nb = nodes[e.b]!;
    const pts = e.pts ?? [];
    const coords: [number, number][] = [[na.x, na.z]];
    for (let k = 0; k + 1 < pts.length; k += 2) coords.push([pts[k]!, pts[k + 1]!]);
    coords.push([nb.x, nb.z]);
    let total = 0;
    for (let i = 1; i < coords.length; i++)
      total += Math.hypot(coords[i]![0] - coords[i - 1]![0], coords[i]![1] - coords[i - 1]![1]);
    let acc = 0;
    for (let i = 1; i < coords.length - 1; i++) {
      acc += Math.hypot(coords[i]![0] - coords[i - 1]![0], coords[i]![1] - coords[i - 1]![1]);
      const f = total > 0 ? acc / total : 0;
      const y = na.y !== undefined && nb.y !== undefined ? na.y + f * (nb.y - na.y) : undefined;
      nodes.push({
        x: coords[i]![0],
        z: coords[i]![1],
        ...(y !== undefined ? { y } : {}),
        curve: true,
      });
      chain.push(nodes.length - 1);
    }
    chain.push(e.b);
    const scale = total > 0 ? e.length / total : 1;
    for (let i = 1; i < chain.length; i++) {
      const a = nodes[chain[i - 1]!]!;
      const b = nodes[chain[i]!]!;
      edges.push({
        a: chain[i - 1]!,
        b: chain[i]!,
        length: Math.hypot(b.x - a.x, b.z - a.z) * scale,
        kind: e.kind,
        stepFree: e.stepFree,
        ...(e.layer !== undefined ? { layer: e.layer } : {}),
        origin: ei,
        alive: true,
      });
    }
  });

  const report: CleanReport = {
    removedPieces: 0,
    removedLength: 0,
    links: 0,
    droppedFragments: 0,
    droppedLength: 0,
    resnappedEntrances: 0,
    unreachableEntrances: 0,
    syntheticDoors: 0,
    gapLinks: 0,
    nodesBefore: nav.nodes.length,
    nodesAfter: 0,
    edgesBefore: nav.edges.length,
    edgesAfter: 0,
  };

  // -- 2. remove pieces inside solids ------------------------------------------------------------
  for (const e of edges) {
    const a = nodes[e.a]!;
    const b = nodes[e.b]!;
    if (solids.insideLength(a.x, a.z, b.x, b.z, minDepth) > maxInside) {
      e.alive = false;
      report.removedPieces++;
      report.removedLength += e.length;
    }
  }

  /** A straight link between two points that never goes deeper than 0.3 m into a footprint. */
  const clearLink = (ax: number, az: number, bx: number, bz: number): boolean =>
    solids.insideLength(ax, az, bx, bz, 0.3, 0.2) === 0;

  /**
   * True when the link from (ax, az) keeps `clearance` from every wall between `skip` metres from
   * its start and 0.3 m before its end (sampled every 0.5 m). A door sits on its wall, so the first
   * metre is exempt; the rest must not hug the wall.
   */
  const awayFromWalls = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    clearance: number,
    skip = 1,
  ): boolean => {
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = skip; d <= len - 0.3; d += 0.5) {
      const t = d / len;
      if (solids.clearance(ax + (bx - ax) * t, az + (bz - az) * t, clearance + 0.5) <= clearance)
        return false;
    }
    return true;
  };

  let nextOrigin = nav.edges.length;
  const addLink = (a: number, b: number, kind = 'connector'): void => {
    const na = nodes[a]!;
    const nb = nodes[b]!;
    edges.push({
      a,
      b,
      length: Math.hypot(nb.x - na.x, nb.z - na.z),
      kind,
      stepFree: true,
      origin: nextOrigin++,
      alive: true,
    });
    report.links++;
  };

  /** Splits a live piece at parameter t; returns the new node (or an endpoint when t is ~0/1). */
  const splitAt = (ei: number, t: number): number => {
    const e = edges[ei]!;
    const a = nodes[e.a]!;
    const b = nodes[e.b]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (t * len < 0.3) return e.a;
    if ((1 - t) * len < 0.3) return e.b;
    const y = a.y !== undefined && b.y !== undefined ? a.y + t * (b.y - a.y) : undefined;
    nodes.push({
      x: a.x + t * (b.x - a.x),
      z: a.z + t * (b.z - a.z),
      ...(y !== undefined ? { y } : {}),
      curve: false,
    });
    const m = nodes.length - 1;
    const second: WEdge = { ...e, a: m, b: e.b, length: e.length * (1 - t) };
    e.b = m;
    e.length = e.length * t;
    edges.push(second);
    return m;
  };

  // Components over live pieces.
  const components = (): { label: Int32Array; size: Float64Array; main: number } => {
    const adj: number[][] = nodes.map(() => []);
    edges.forEach((e, i) => {
      if (!e.alive) return;
      adj[e.a]!.push(i);
      adj[e.b]!.push(i);
    });
    const label = new Int32Array(nodes.length).fill(-1);
    const sizes: number[] = [];
    let count = 0;
    for (let s = 0; s < nodes.length; s++) {
      if (label[s] !== -1 || adj[s]!.length === 0) continue;
      let len = 0;
      const stack = [s];
      label[s] = count;
      while (stack.length) {
        const u = stack.pop()!;
        for (const ei of adj[u]!) {
          const e = edges[ei]!;
          const v = e.a === u ? e.b : e.a;
          if (e.a === u) len += e.length;
          if (label[v] === -1) {
            label[v] = count;
            stack.push(v);
          }
        }
      }
      sizes.push(len);
      count++;
    }
    let main = 0;
    sizes.forEach((l, i) => {
      if (l > sizes[main]!) main = i;
    });
    return { label, size: Float64Array.from(sizes), main };
  };

  /** Nearest point (on a live piece whose node `a` has label `target`) to (x, z) with a clear link. */
  const nearestClear = (
    x: number,
    z: number,
    label: Int32Array,
    target: number,
    maxD: number,
    wallClearance = 0,
  ): { edge: number; t: number; d: number } | null => {
    const cand: { edge: number; t: number; d: number }[] = [];
    edges.forEach((e, i) => {
      if (!e.alive || label[e.a] !== target) return;
      const a = nodes[e.a]!;
      const b = nodes[e.b]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz;
      let t = len2 > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(a.x + t * dx - x, a.z + t * dz - z);
      if (d <= maxD) cand.push({ edge: i, t, d });
    });
    cand.sort((p, q) => p.d - q.d);
    let fallback: { edge: number; t: number; d: number } | null = null;
    for (const c of cand.slice(0, 40)) {
      const e = edges[c.edge]!;
      const a = nodes[e.a]!;
      const b = nodes[e.b]!;
      const px = a.x + c.t * (b.x - a.x);
      const pz = a.z + c.t * (b.z - a.z);
      if (!clearLink(x, z, px, pz)) continue;
      if (wallClearance <= 0 || awayFromWalls(x, z, px, pz, wallClearance)) return c;
      fallback ??= c;
    }
    if (fallback && wallClearance > 0) {
      // No link keeps clear of the walls when it leaves straight for an edge's nearest point (the
      // path runs along the wall): try other points of the nearby edges, every metre, and take
      // the closest one that is clear, unless it is much further than the wall-hugging link.
      let best: { edge: number; t: number; d: number } | null = null;
      for (const c of cand.slice(0, 40)) {
        const e = edges[c.edge]!;
        const a = nodes[e.a]!;
        const b = nodes[e.b]!;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const n = Math.max(1, Math.floor(len));
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          const px = a.x + t * (b.x - a.x);
          const pz = a.z + t * (b.z - a.z);
          const d = Math.hypot(px - x, pz - z);
          if (d > maxD || (best && d >= best.d)) continue;
          if (clearLink(x, z, px, pz) && awayFromWalls(x, z, px, pz, wallClearance))
            best = { edge: c.edge, t, d };
        }
      }
      if (best && best.d <= fallback.d + 25) return best;
    }
    return fallback;
  };

  // -- 3. join cut-off pieces back -------------------------------------------------------------
  const hasEntrance = (label: Int32Array, comp: number): boolean =>
    nodes.some((n, i) => label[i] === comp && n.b !== undefined);
  for (let round = 0; round < 50; round++) {
    const { label, size, main } = components();
    let joined = false;
    for (let c = 0; c < size.length; c++) {
      if (c === main) continue;
      if (size[c]! < minFragment && !hasEntrance(label, c)) continue;
      // Best clear link from any node of the fragment to the main network.
      let best: { from: number; edge: number; t: number; d: number } | null = null;
      for (let i = 0; i < nodes.length; i++) {
        if (label[i] !== c) continue;
        if (solids.depth(nodes[i]!.x, nodes[i]!.z) > 0.3) continue;
        const hit = nearestClear(
          nodes[i]!.x,
          nodes[i]!.z,
          label,
          main,
          best ? Math.min(best.d, maxLink) : maxLink,
        );
        if (hit && (!best || hit.d < best.d)) best = { from: i, ...hit };
      }
      if (best) {
        const m = splitAt(best.edge, best.t);
        if (m !== best.from) addLink(best.from, m);
        joined = true;
        break; // labels changed: recompute
      }
    }
    if (!joined) break;
  }

  // Drop everything not in the main network.
  {
    const { label, size, main } = components();
    for (const e of edges) {
      if (e.alive && label[e.a] !== main) {
        e.alive = false;
        report.droppedLength += e.length;
      }
    }
    report.droppedFragments = size.length - 1;
  }

  // -- 3b. gap links -------------------------------------------------------------------------------
  // With indoor passages gone, open ground that OSM has no path across (a gap between buildings, a
  // lawn) can leave a pocket whose only way out is a long walk round. The 3D world lets the player
  // walk on open ground, so join two network nodes by a straight link when it is short, keeps
  // `gapClearance` from every wall, crosses no other path, and saves a long detour.

  function addGapLinks(): number {
    const liveIdx = (): number[] => edges.flatMap((e, i) => (e.alive ? [i] : []));
    const adj = new Map<number, { to: number; len: number }[]>();
    const link = (a: number, b: number, len: number): void => {
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      adj.get(a)!.push({ to: b, len });
      adj.get(b)!.push({ to: a, len });
    };
    // Nodes on bridges / in tunnels are not at ground level: never link to them.
    const layered = new Set<number>();
    for (const i of liveIdx()) {
      const e = edges[i]!;
      link(e.a, e.b, e.length);
      if (e.layer) layered.add(e.a).add(e.b);
    }
    const used = [...adj.keys()].filter((i) => !layered.has(i));
    // Grid of nodes and of live segments (for the crossing test).
    const cell = gapLink;
    const key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    const nodeGrid = new Map<string, number[]>();
    for (const i of used) {
      const k = key(nodes[i]!.x, nodes[i]!.z);
      if (!nodeGrid.has(k)) nodeGrid.set(k, []);
      nodeGrid.get(k)!.push(i);
    }
    const segs = liveIdx().map((i) => [edges[i]!.a, edges[i]!.b] as const);
    const crossesPath = (a: number, b: number): boolean => {
      const p = nodes[a]!;
      const q = nodes[b]!;
      for (const [u, v] of segs) {
        if (u === a || u === b || v === a || v === b) continue;
        if (segmentsCross(p, q, nodes[u]!, nodes[v]!)) return true;
      }
      return false;
    };
    const wallFree = (a: number, b: number): boolean => {
      const p = nodes[a]!;
      const q = nodes[b]!;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const n = Math.max(1, Math.ceil(len / 0.5));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        if (
          solids.clearance(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t, gapClearance + 0.5) <=
          gapClearance
        )
          return false;
      }
      return true;
    };
    /** Network distance from a to b if it is below `limit`, else Infinity (bounded Dijkstra). */
    const within = (a: number, b: number, limit: number): number => {
      const dist = new Map<number, number>([[a, 0]]);
      const open: [number, number][] = [[0, a]];
      while (open.length) {
        let bi = 0;
        for (let i = 1; i < open.length; i++) if (open[i]![0] < open[bi]![0]) bi = i;
        const [d, u] = open.splice(bi, 1)[0]!;
        if (u === b) return d;
        if (d > (dist.get(u) ?? Infinity)) continue;
        for (const { to, len } of adj.get(u) ?? []) {
          const nd = d + len;
          if (nd <= limit && nd < (dist.get(to) ?? Infinity)) {
            dist.set(to, nd);
            open.push([nd, to]);
          }
        }
      }
      return Infinity;
    };
    // Candidate pairs, shortest first.
    const cand: [number, number, number][] = [];
    for (const a of used) {
      const p = nodes[a]!;
      const cx = Math.floor(p.x / cell);
      const cz = Math.floor(p.z / cell);
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++)
          for (const b of nodeGrid.get(`${cx + dx},${cz + dz}`) ?? []) {
            if (b <= a) continue;
            const d = Math.hypot(nodes[b]!.x - p.x, nodes[b]!.z - p.z);
            if (d >= 1 && d <= gapLink) cand.push([d, a, b]);
          }
    }
    cand.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
    let added = 0;
    const heightOf = (i: number): number | undefined =>
      nodes[i]!.y ?? ground?.(nodes[i]!.x, nodes[i]!.z);
    for (const [d, a, b] of cand) {
      const ha = heightOf(a);
      const hb = heightOf(b);
      if (ha !== undefined && hb !== undefined && Math.abs(hb - ha) > gapMaxGrade * d) continue;
      const limit = Math.max(gapDetour * d, d + gapExtra);
      if (within(a, b, limit) < Infinity) continue;
      if (!wallFree(a, b) || crossesPath(a, b)) continue;
      addLink(a, b, 'connector');
      link(a, b, d);
      segs.push([a, b]);
      added++;
    }
    return added;
  }

  // -- 4. doors -----------------------------------------------------------------------------------
  const { label: finalLabel, main: finalMain } = components();
  const inMain = (i: number): boolean => finalLabel[i] === finalMain;
  // Node index by original id (entrances refer to original node ids).
  const byOrig = new Map<number, number>();
  nodes.forEach((n, i) => {
    if (n.orig !== undefined) byOrig.set(n.orig, i);
  });
  const entranceNode = new Map<RawEntrance, number | null>();
  for (const b of buildings) {
    for (const e of b.entrances) {
      if (e.node === undefined) {
        entranceNode.set(e, null);
        continue;
      }
      const cur = byOrig.get(e.node);
      if (cur !== undefined && inMain(cur)) {
        entranceNode.set(e, cur);
        continue;
      }
      // Re-snap: a new node at the door, linked to the nearest clear point of the network.
      const hit = nearestClear(e.x, e.z, finalLabel, finalMain, maxEntranceLink, doorClearance);
      if (!hit || ENTRANCE_NO_NODE.has(e.type ?? '')) {
        entranceNode.set(e, null);
        if (!ENTRANCE_NO_NODE.has(e.type ?? '')) report.unreachableEntrances++;
        continue;
      }
      const m = splitAt(hit.edge, hit.t);
      finalLabel[m] = finalMain;
      let door: number;
      if (hit.d < 0.3) door = m;
      else {
        nodes.push({
          x: e.x,
          z: e.z,
          ...(nodes[m]!.y !== undefined ? { y: nodes[m]!.y } : {}),
          curve: false,
        });
        door = nodes.length - 1;
        addLink(door, m);
      }
      nodes[door]!.b = b.id;
      entranceNode.set(e, door);
      report.resnappedEntrances++;
    }
  }
  // A building that had doors on the network but lost all of them (e.g. its only door is a
  // connecting door inside a neighbour) gets a synthetic door: the point of its outline closest to
  // the network by a clear link.
  for (const b of buildings) {
    if (!b.outline || b.outline.length < 3) continue;
    const hadNode = b.entrances.some((e) => e.node !== undefined);
    const hasNode = b.entrances.some((e) => {
      const n = entranceNode.get(e);
      return n !== null && n !== undefined;
    });
    if (!hadNode || hasNode) continue;
    let best: { x: number; z: number; hit: { edge: number; t: number; d: number } } | null = null;
    const ring = b.outline;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i]!;
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      const steps = Math.max(1, Math.round(len / 1.5));
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        const px = ax + t * (bx - ax);
        const pz = az + t * (bz - az);
        for (const sgn of [1, -1]) {
          const qx = px + sgn * nx * 0.4;
          const qz = pz + sgn * nz * 0.4;
          if (solids.at(qx, qz)) continue; // inside this or another building
          const hit = nearestClear(qx, qz, finalLabel, finalMain, best ? best.hit.d : 40);
          if (hit && (!best || hit.d < best.hit.d)) best = { x: px, z: pz, hit };
        }
      }
    }
    if (!best) continue;
    const m = splitAt(best.hit.edge, best.hit.t);
    finalLabel[m] = finalMain;
    nodes.push({
      x: round2(best.x),
      z: round2(best.z),
      ...(nodes[m]!.y !== undefined ? { y: nodes[m]!.y } : {}),
      curve: false,
    });
    const door = nodes.length - 1;
    addLink(door, m);
    nodes[door]!.b = b.id;
    const entrance: RawEntrance = {
      x: round2(best.x),
      z: round2(best.z),
      type: 'synthetic',
      synthetic: true,
    };
    b.entrances.push(entrance);
    entranceNode.set(entrance, door);
    report.syntheticDoors++;
  }

  // Gap links last, so a second run finds nothing new (doors above split edges into new nodes).
  if (gapLink > 0) report.gapLinks = addGapLinks();

  // -- 5. merge curve pieces back, renumber ---------------------------------------------------------
  const live = edges.filter((e) => e.alive);
  const deg = new Int32Array(nodes.length);
  for (const e of live) {
    deg[e.a]!++;
    deg[e.b]!++;
  }
  const keepNode = (i: number): boolean =>
    deg[i]! > 0 && (!nodes[i]!.curve || deg[i] !== 2 || nodes[i]!.b !== undefined);
  // Pieces around each mergeable curve node.
  const incident: number[][] = nodes.map(() => []);
  live.forEach((e, i) => {
    incident[e.a]!.push(i);
    incident[e.b]!.push(i);
  });
  const used = new Uint8Array(live.length);
  const outNodes: RawNavNode[] = [];
  const newId = new Int32Array(nodes.length).fill(-1);
  const idOf = (i: number): number => {
    if (newId[i] === -1) {
      const n = nodes[i]!;
      newId[i] = outNodes.length;
      outNodes.push({
        id: outNodes.length,
        x: round2(n.x),
        z: round2(n.z),
        ...(n.y !== undefined ? { y: round2(n.y) } : {}),
      });
    }
    return newId[i]!;
  };
  // Keep the original node order first (stable ids for the untouched part of the network).
  for (let i = 0; i < nodes.length; i++) if (keepNode(i) && !nodes[i]!.curve) idOf(i);
  const outEdges: RawNavEdge[] = [];
  const isKept = Uint8Array.from(nodes, (_, i) => (keepNode(i) ? 1 : 0));
  /** Walks from kept node `from` along piece `ei` through merge nodes to the next kept node. */
  const emitChain = (from: number, ei: number): void => {
    const pts: number[] = [];
    let length = 0;
    let cur = from;
    const first = live[ei]!;
    for (;;) {
      used[ei] = 1;
      const e = live[ei]!;
      length += e.length;
      cur = e.a === cur ? e.b : e.a;
      if (isKept[cur]) break;
      const k = incident[cur]!.find((j) => !used[j]);
      if (k === undefined) {
        isKept[cur] = 1; // closed loop of curve points: keep this one
        break;
      }
      pts.push(round2(nodes[cur]!.x), round2(nodes[cur]!.z));
      ei = k;
    }
    const a = idOf(from);
    const b = idOf(cur);
    if (a === b) return;
    const pa = outNodes[a]!;
    const pb = outNodes[b]!;
    const straight = Math.hypot(pb.x - pa.x, pb.z - pa.z);
    const out: RawNavEdge = {
      a,
      b,
      length: ceil2(Math.max(length, straight, 0.01)),
      kind: first.kind,
      stepFree: first.stepFree,
    };
    if (first.layer !== undefined) out.layer = first.layer;
    if (pts.length) out.pts = pts;
    if (out.a > out.b) {
      // Canonical direction (a < b), so running the step again gives the same file.
      [out.a, out.b] = [out.b, out.a];
      if (out.pts) {
        const rev: number[] = [];
        for (let k = out.pts.length - 2; k >= 0; k -= 2) rev.push(out.pts[k]!, out.pts[k + 1]!);
        out.pts = rev;
      }
    }
    outEdges.push(out);
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < nodes.length; i++) {
      if (!isKept[i]) continue;
      for (const ei of incident[i]!) if (!used[ei]) emitChain(i, ei);
    }
    // Anything left is a loop made only of curve points: keep one node of it and go again.
    const rest = live.findIndex((_, i) => !used[i]);
    if (rest < 0) break;
    isKept[live[rest]!.a] = 1;
    pass = -1;
  }

  // Stable order (so running the step again gives the same file).
  outEdges.sort(
    (p, q) =>
      Math.min(p.a, p.b) - Math.min(q.a, q.b) ||
      Math.max(p.a, p.b) - Math.max(q.a, q.b) ||
      p.length - q.length,
  );

  // Entrance tags: exactly the nodes that entrances point at.
  for (const b of buildings) {
    for (const e of b.entrances) {
      const n = entranceNode.get(e);
      if (n === null || n === undefined || newId[n] === -1) {
        delete e.node;
        continue;
      }
      e.node = newId[n]!;
      outNodes[newId[n]!]!.b = b.id;
    }
  }

  report.nodesAfter = outNodes.length;
  report.edgesAfter = outEdges.length;
  report.removedLength = Math.round(report.removedLength);
  report.droppedLength = Math.round(report.droppedLength);
  return { nav: { ...nav, nodes: outNodes, edges: outEdges }, report };
}

/** Rounds up to 0.01 m (lengths must never drop below the straight distance). */
function ceil2(v: number): number {
  return Math.ceil(v * 100 - 1e-6) / 100;
}

/** True when segments pq and uv properly cross (touching at an end does not count). */
function segmentsCross(
  p: { x: number; z: number },
  q: { x: number; z: number },
  u: { x: number; z: number },
  v: { x: number; z: number },
): boolean {
  const o = (a: typeof p, b: typeof p, c: typeof p) =>
    (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const d1 = o(u, v, p);
  const d2 = o(u, v, q);
  const d3 = o(p, q, u);
  const d4 = o(p, q, v);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
