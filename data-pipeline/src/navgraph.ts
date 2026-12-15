import { BBOX } from './lib/config.js';
import { closestOnSegment, pointInRing, project, r2, type XZ } from './lib/geo.js';
import { assembleMultipolygon, isClosed, wayCoords, type OsmData, type OsmWay } from './lib/osm.js';
import type { AddEdgeOverride, Building, Entrance } from './buildings.js';
import type { Terrain } from './terrain.js';

export interface GNode {
  id: number;
  x: number;
  z: number;
  y: number;
  /** building id, for entrance nodes */
  b?: string;
}
export interface GEdge {
  a: number;
  b: number;
  length: number;
  kind: string;
  stepFree: boolean;
  /** OSM `layer` when non-zero (-1 = underground/tunnel, 1+ = bridge/skywalk); omitted for ground level */
  layer?: number;
  /** intermediate polyline vertices between a and b, flat [x0,z0,x1,z1,...] */
  pts?: number[];
}
export interface NavGraphResult {
  nodes: GNode[];
  edges: GEdge[];
  stats: Record<string, number | string>;
}

interface WalkWay {
  way: OsmWay;
  kind: string;
  stepFree: boolean;
}
const layerOf = (w: OsmWay): number => {
  const l = parseInt(w.tags.layer ?? '0', 10);
  return Number.isFinite(l) ? l : 0;
};

const ROAD_HW = new Set(['living_street', 'residential', 'unclassified', 'tertiary', 'tertiary_link']);

export function classifyWay(w: OsmWay): { kind: string; stepFree: boolean } | null {
  const t = w.tags;
  const hw = t.highway;
  if (!hw) return null;
  if (t.foot === 'no' || t.indoor === 'yes') return null;
  if ((t.access === 'no' || t.access === 'private') && !['yes', 'designated', 'permissive'].includes(t.foot ?? '')) return null;
  let kind: string | null = null;
  switch (hw) {
    case 'footway':
      if (t.area === 'yes') return null;
      if (t.footway === 'access_aisle') return null;
      kind = t.footway === 'sidewalk' ? 'sidewalk' : t.footway === 'crossing' || t.footway === 'traffic_island' ? 'crossing' : 'footway';
      break;
    case 'path':
    case 'track':
      kind = 'path';
      break;
    case 'pedestrian':
      if (t.area === 'yes') return null;
      kind = 'pedestrian';
      break;
    case 'steps':
      kind = 'steps';
      break;
    case 'cycleway':
      kind = 'cycleway';
      break;
    case 'service':
      kind = 'service';
      break;
    default:
      if (ROAD_HW.has(hw)) kind = 'road';
  }
  if (!kind) return null;
  const stepFree = kind !== 'steps' && t.wheelchair !== 'no';
  return { kind, stepFree };
}

// ----- spatial index over polyline segments ---------------------------------------------------
class SegIndex {
  private cells = new Map<string, number[]>();
  constructor(
    private edges: { poly: XZ[] }[],
    private cell = 25,
  ) {
    edges.forEach((e, ei) => {
      for (let s = 0; s < e.poly.length - 1; s++) {
        const [ax, az] = e.poly[s],
          [bx, bz] = e.poly[s + 1];
        for (let cx = Math.floor(Math.min(ax, bx) / cell); cx <= Math.floor(Math.max(ax, bx) / cell); cx++)
          for (let cz = Math.floor(Math.min(az, bz) / cell); cz <= Math.floor(Math.max(az, bz) / cell); cz++) {
            const k = `${cx},${cz}`;
            const arr = this.cells.get(k);
            if (arr) arr.push(ei * 4096 + s);
            else this.cells.set(k, [ei * 4096 + s]);
          }
      }
    });
  }
  nearest(px: number, pz: number, maxD: number): { edge: number; seg: number; x: number; z: number; t: number; d: number } | null {
    let best: { edge: number; seg: number; x: number; z: number; t: number; d: number } | null = null;
    const c = this.cell;
    const r = Math.ceil(maxD / c);
    const cx0 = Math.floor(px / c),
      cz0 = Math.floor(pz / c);
    const seen = new Set<number>();
    for (let cx = cx0 - r; cx <= cx0 + r; cx++)
      for (let cz = cz0 - r; cz <= cz0 + r; cz++) {
        const arr = this.cells.get(`${cx},${cz}`);
        if (!arr) continue;
        for (const code of arr) {
          if (seen.has(code)) continue;
          seen.add(code);
          const ei = Math.floor(code / 4096),
            s = code % 4096;
          const poly = this.edges[ei].poly;
          const q = closestOnSegment(px, pz, poly[s][0], poly[s][1], poly[s + 1][0], poly[s + 1][1]);
          if (q.d <= maxD && (!best || q.d < best.d)) best = { edge: ei, seg: s, ...q };
        }
      }
    return best;
  }
}

interface MutNode {
  x: number;
  z: number;
  osm?: number;
  b?: string;
}
interface MutEdge {
  a: number;
  b: number;
  kind: string;
  stepFree: boolean;
  layer: number;
  poly: XZ[];
}

/**
 * Adds the `addEdges` overrides to the graph (before the largest-component filter). Each end point of a link is
 * joined to the network: an existing node within 1 m is reused, otherwise the nearest edge within `snap` metres is
 * split at that point, otherwise a free node is created (the caller then checks that the link ended up connected).
 * Returns one graph node per link (to check connectivity).
 */
function applyAddEdges(
  specs: AddEdgeOverride[],
  nodes: MutNode[],
  edges: MutEdge[],
  addEdge: (a: number, b: number, kind: string, stepFree: boolean, poly: XZ[], layer?: number) => void,
  stats: Record<string, number | string>,
): { id: string; node: number }[] {
  const NODE_REUSE = 1;
  const out: { id: string; node: number }[] = [];
  const ids = new Set<string>();
  const log: string[] = [];
  const resolve = (x: number, z: number, snap: number, what: string): number => {
    let best = -1,
      bd = NODE_REUSE;
    nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d <= bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0) {
      log.push(`${what}: node ${best}`);
      return best;
    }
    const q = new SegIndex(edges).nearest(x, z, snap);
    if (!q) {
      nodes.push({ x, z });
      log.push(`${what}: free node`);
      return nodes.length - 1;
    }
    const e = edges[q.edge];
    let arc = 0;
    for (let i = 0; i < q.seg; i++) arc += Math.hypot(e.poly[i + 1][0] - e.poly[i][0], e.poly[i + 1][1] - e.poly[i][1]);
    arc += Math.hypot(q.x - e.poly[q.seg][0], q.z - e.poly[q.seg][1]);
    if (arc <= NODE_REUSE) return e.a;
    if (arc >= polyLen(e.poly) - NODE_REUSE) return e.b;
    const mid = nodes.length;
    nodes.push({ x: q.x, z: q.z });
    const second: MutEdge = { ...e, a: mid, poly: [[q.x, q.z], ...e.poly.slice(q.seg + 1)] };
    e.poly = [...e.poly.slice(0, q.seg + 1), [q.x, q.z]];
    e.b = mid;
    edges.push(second);
    log.push(`${what}: split ${e.kind} edge`);
    return mid;
  };
  for (const s of specs) {
    if (ids.has(s.id)) throw new Error(`addEdges: duplicate id "${s.id}"`);
    ids.add(s.id);
    if (!s.points || s.points.length < 2) throw new Error(`addEdges "${s.id}": needs at least 2 points`);
    const kind = s.kind ?? 'path';
    const pts = s.points.map(([lat, lon]) => {
      const p = project(lat, lon);
      return [p.x, p.z] as XZ;
    });
    const snap = s.snap ?? 3;
    const a = resolve(pts[0][0], pts[0][1], snap, `${s.id}.from`);
    const b = resolve(pts[pts.length - 1][0], pts[pts.length - 1][1], snap, `${s.id}.to`);
    if (a === b) throw new Error(`addEdges "${s.id}": both ends resolve to the same node`);
    const poly: XZ[] = [[nodes[a].x, nodes[a].z], ...pts.slice(1, -1), [nodes[b].x, nodes[b].z]];
    const before = edges.length;
    addEdge(a, b, kind, s.stepFree ?? kind !== 'steps', poly, s.layer ?? 0);
    if (edges.length === before) throw new Error(`addEdges "${s.id}": duplicates an existing edge`);
    out.push({ id: s.id, node: a });
  }
  stats.addedEdges = specs.length;
  stats.addedEdgeEnds = log.join('; ');
  return out;
}

const polyLen = (p: XZ[]): number => {
  let l = 0;
  for (let i = 0; i < p.length - 1; i++) l += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
  return l;
};

export function buildNavGraph(osm: OsmData, buildings: Building[], terrain: Terrain, addEdges: AddEdgeOverride[] = []): NavGraphResult {
  const stats: Record<string, number | string> = {};
  const sw = project(BBOX.south, BBOX.west),
    ne = project(BBOX.north, BBOX.east);
  const inBox = (x: number, z: number): boolean => x >= Math.min(sw.x, ne.x) && x <= Math.max(sw.x, ne.x) && z >= Math.min(sw.z, ne.z) && z <= Math.max(sw.z, ne.z);

  // 1. select walkable ways
  const walk: WalkWay[] = [];
  for (const w of osm.ways.values()) {
    const c = classifyWay(w);
    if (c && w.nodes.length >= 2) walk.push({ way: w, ...c });
  }
  stats.walkableWays = walk.length;

  // 2. junction nodes = shared by 2+ ways, way endpoints (loops: first/last handled)
  const usage = new Map<number, number>();
  for (const { way } of walk) for (const n of new Set(way.nodes)) usage.set(n, (usage.get(n) ?? 0) + 1);
  const isJunction = (id: number, way: OsmWay, i: number): boolean =>
    i === 0 || i === way.nodes.length - 1 || (usage.get(id) ?? 0) > 1;

  // internal node/edge arrays (osm id -> graph index)
  const nodes: { x: number; z: number; osm?: number; b?: string }[] = [];
  const nodeOf = new Map<number, number>();
  const gnode = (osmId: number): number => {
    let g = nodeOf.get(osmId);
    if (g === undefined) {
      const n = osm.nodes.get(osmId)!;
      g = nodes.length;
      nodes.push({ x: n.x, z: n.z, osm: osmId });
      nodeOf.set(osmId, g);
    }
    return g;
  };
  interface IEdge {
    a: number;
    b: number;
    kind: string;
    stepFree: boolean;
    layer: number;
    poly: XZ[]; // full polyline including endpoints
  }
  let edges: IEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (a: number, b: number, kind: string, stepFree: boolean, poly: XZ[], layer = 0): void => {
    if (a === b) return;
    const len = polyLen(poly);
    if (len < 0.05) return;
    const key = `${Math.min(a, b)}-${Math.max(a, b)}-${Math.round(len)}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ a, b, kind, stepFree, layer, poly });
  };

  let droppedOutside = 0;
  for (const { way, kind, stepFree } of walk) {
    const coords = wayCoords(osm, way);
    if (!coords) continue;
    // split into [start..junction] runs; loops get an extra split point at the middle
    const splitIdx: number[] = [];
    for (let i = 0; i < way.nodes.length; i++) if (isJunction(way.nodes[i], way, i)) splitIdx.push(i);
    if (way.nodes[0] === way.nodes[way.nodes.length - 1] && splitIdx.length === 2 && way.nodes.length > 4) splitIdx.splice(1, 0, Math.floor(way.nodes.length / 2));
    for (let k = 0; k < splitIdx.length - 1; k++) {
      const i0 = splitIdx[k],
        i1 = splitIdx[k + 1];
      const poly = coords.slice(i0, i1 + 1);
      // keep only edges whose endpoints are within the campus bbox
      if (!inBox(poly[0][0], poly[0][1]) || !inBox(poly[poly.length - 1][0], poly[poly.length - 1][1])) {
        droppedOutside++;
        continue;
      }
      addEdge(gnode(way.nodes[i0]), gnode(way.nodes[i1]), kind, stepFree, poly, layerOf(way));
    }
  }
  stats.edgesDroppedOutsideBbox = droppedOutside;

  // 2b. pedestrian areas (plazas): connect boundary-touching junctions across the open space
  const areas: { outer: XZ[]; holes: XZ[][] }[] = [];
  for (const w of osm.ways.values()) {
    if (w.tags.area === 'yes' && (w.tags.highway === 'pedestrian' || w.tags.highway === 'footway') && isClosed(w)) {
      const c = wayCoords(osm, w);
      if (c) areas.push({ outer: c.slice(0, -1), holes: [] });
    }
  }
  for (const r of osm.relations.values()) {
    if (r.tags.type === 'multipolygon' && r.tags.area === 'yes' && (r.tags.highway === 'pedestrian' || r.tags.highway === 'footway')) areas.push(...assembleMultipolygon(osm, r));
  }
  const bldRings = buildings.flatMap((b) => [b.outline, ...(b.holes ?? [])]);
  let plazaEdges = 0;
  for (const ar of areas) {
    const touching: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      let d = Infinity;
      for (let s = 0; s < ar.outer.length; s++) {
        const a = ar.outer[s],
          b = ar.outer[(s + 1) % ar.outer.length];
        d = Math.min(d, closestOnSegment(n.x, n.z, a[0], a[1], b[0], b[1]).d);
        if (d < 1.5) break;
      }
      if (d < 1.5) touching.push(i);
    }
    for (let i = 0; i < touching.length; i++)
      for (let j = i + 1; j < touching.length; j++) {
        const A = nodes[touching[i]],
          B = nodes[touching[j]];
        const L = Math.hypot(A.x - B.x, A.z - B.z);
        if (L < 2 || L > 160) continue;
        let ok = true;
        const steps = Math.ceil(L / 3);
        for (let s = 1; s < steps && ok; s++) {
          const f = s / steps;
          const px = A.x + (B.x - A.x) * f,
            pz = A.z + (B.z - A.z) * f;
          if (!pointInRing(px, pz, ar.outer) || ar.holes.some((h) => pointInRing(px, pz, h)) || bldRings.some((br) => pointInRing(px, pz, br))) ok = false;
        }
        if (ok) {
          const before = edges.length;
          addEdge(touching[i], touching[j], 'plaza', true, [[A.x, A.z], [B.x, B.z]]);
          if (edges.length > before) plazaEdges++;
        }
      }
  }
  stats.pedestrianAreas = areas.length;
  stats.plazaEdges = plazaEdges;

  // 2c. links missing in OSM (overrides.json `addEdges`)
  const added = applyAddEdges(addEdges, nodes, edges, addEdge, stats);

  // 3. keep the largest connected component
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const used = new Set<number>();
  for (const e of edges) {
    used.add(e.a);
    used.add(e.b);
    parent[find(e.a)] = find(e.b);
  }
  const compSize = new Map<number, number>();
  for (const i of used) compSize.set(find(i), (compSize.get(find(i)) ?? 0) + 1);
  const sizes = [...compSize.entries()].sort((a, b) => b[1] - a[1]);
  const mainRoot = sizes[0][0];
  stats.nodesBeforeComponentFilter = used.size;
  stats.componentsBeforeFilter = sizes.length;
  stats.largestComponentNodes = sizes[0][1];
  stats.secondLargestComponentNodes = sizes[1]?.[1] ?? 0;
  stats.nodesDroppedDisconnected = used.size - sizes[0][1];
  stats.droppedComponents = sizes
    .slice(1, 8)
    .map(([root, n]) => {
      let sx = 0,
        sz = 0,
        c = 0;
      for (const i of used)
        if (find(i) === root) {
          sx += nodes[i].x;
          sz += nodes[i].z;
          c++;
        }
      return `${n} nodes @ (${Math.round(sx / c)},${Math.round(sz / c)})`;
    })
    .join('; ');
  for (const a of added) if (find(a.node) !== mainRoot) throw new Error(`addEdges "${a.id}" is not connected to the main walkway network`);
  stats.edgesDroppedDisconnected = edges.filter((e) => find(e.a) !== mainRoot).length;
  edges = edges.filter((e) => find(e.a) === mainRoot);

  // compact node numbering
  const remap = new Map<number, number>();
  const kept: typeof nodes = [];
  for (const e of edges)
    for (const n of [e.a, e.b])
      if (!remap.has(n)) {
        remap.set(n, kept.length);
        kept.push(nodes[n]);
      }
  for (const e of edges) {
    e.a = remap.get(e.a)!;
    e.b = remap.get(e.b)!;
  }
  nodes.length = 0;
  nodes.push(...kept);
  stats.nodesAfterComponentFilter = nodes.length;

  // 4. entrances: real entrances, plus synthetic entrances for buildings without one
  const NO_SYNTH = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'residential', 'bungalow', 'garage', 'garages', 'carport', 'shed', 'hut', 'cabin', 'roof', 'kiosk', 'storage_tank', 'shelter', 'greenhouse']);
  const NO_CONNECT = new Set(['emergency', 'exit']);
  const MAX_SNAP = 80;
  const idxA = new SegIndex(edges);

  let synthetic = 0,
    syntheticSkipped = 0,
    entrancesUnsnapped = 0;
  const jobs: { b: Building; e: Entrance }[] = [];
  for (const b of buildings) {
    const connectable = b.entrances.filter((e) => !NO_CONNECT.has(e.type));
    if (connectable.length === 0) {
      if (NO_SYNTH.has(b.buildingType)) {
        syntheticSkipped++;
      } else {
        // closest outline point (sampled every ~1 m) to the graph
        let best: { x: number; z: number; d: number } | null = null;
        const rings = [b.outline, ...(b.holes ?? []).slice(0, 0)];
        for (const ring of rings)
          for (let i = 0; i < ring.length; i++) {
            const [ax, az] = ring[i],
              [bx, bz] = ring[(i + 1) % ring.length];
            const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
            for (let s = 0; s < n; s++) {
              const px = ax + ((bx - ax) * s) / n,
                pz = az + ((bz - az) * s) / n;
              const q = idxA.nearest(px, pz, MAX_SNAP);
              if (q && (!best || q.d < best.d)) best = { x: px, z: pz, d: q.d };
            }
          }
        if (best) {
          const e: Entrance = { x: r2(best.x), z: r2(best.z), type: 'synthetic', synthetic: true };
          b.entrances.push(e);
          synthetic++;
        } else syntheticSkipped++;
      }
    }
    for (const e of b.entrances) if (!NO_CONNECT.has(e.type)) jobs.push({ b, e });
  }
  stats.syntheticEntrances = synthetic;
  stats.syntheticSkipped = syntheticSkipped;

  // snap every entrance onto the (original) graph, group by edge so each edge is split once
  interface Snap {
    job: { b: Building; e: Entrance };
    edge: number;
    seg: number;
    x: number;
    z: number;
    s: number; // arc length along the edge polyline
    d: number;
  }
  const snaps: Snap[] = [];
  const osmToNode = new Map<number, number>();
  nodes.forEach((n, i) => n.osm !== undefined && osmToNode.set(n.osm, i));
  const entranceNode = new Map<{ b: Building; e: Entrance }, number>();
  for (const job of jobs) {
    // entrance node already part of the walkable network?
    if (job.e.osm !== undefined && osmToNode.has(job.e.osm)) {
      entranceNode.set(job, osmToNode.get(job.e.osm)!);
      continue;
    }
    const q = idxA.nearest(job.e.x, job.e.z, MAX_SNAP);
    if (!q) {
      entrancesUnsnapped++;
      continue;
    }
    const poly = edges[q.edge].poly;
    let s = 0;
    for (let i = 0; i < q.seg; i++) s += Math.hypot(poly[i + 1][0] - poly[i][0], poly[i + 1][1] - poly[i][1]);
    s += Math.hypot(q.x - poly[q.seg][0], q.z - poly[q.seg][1]);
    snaps.push({ job, edge: q.edge, seg: q.seg, x: q.x, z: q.z, s, d: q.d });
  }
  stats.entrancesUnsnapped = entrancesUnsnapped;

  const byEdge = new Map<number, Snap[]>();
  for (const sn of snaps) byEdge.set(sn.edge, [...(byEdge.get(sn.edge) ?? []), sn]);
  const newEdges: IEdge[] = [];
  const removed = new Set<number>();
  const connectors: { from: number; to: number; x: number; z: number; ex: number; ez: number; d: number; job: Snap['job'] }[] = [];
  for (const [ei, list] of byEdge) {
    const e = edges[ei];
    const total = polyLen(e.poly);
    list.sort((p, q) => p.s - q.s);
    // cut points along the edge, merged within 0.75 m of each other / the ends
    const cuts: { s: number; node: number }[] = [];
    for (const sn of list) {
      let node: number;
      if (sn.s <= 0.75) node = e.a;
      else if (sn.s >= total - 0.75) node = e.b;
      else {
        const last = cuts[cuts.length - 1];
        if (last && sn.s - last.s <= 0.75) node = last.node;
        else {
          node = nodes.length;
          nodes.push({ x: sn.x, z: sn.z });
          cuts.push({ s: sn.s, node });
        }
      }
      connectors.push({ from: node, to: -1, x: sn.x, z: sn.z, ex: sn.job.e.x, ez: sn.job.e.z, d: sn.d, job: sn.job });
    }
    if (cuts.length) {
      removed.add(ei);
      // walk the polyline, emitting pieces between cut points
      let acc = 0,
        piece: XZ[] = [e.poly[0]],
        from = e.a,
        ci = 0;
      for (let i = 0; i < e.poly.length - 1; i++) {
        const segL = Math.hypot(e.poly[i + 1][0] - e.poly[i][0], e.poly[i + 1][1] - e.poly[i][1]);
        while (ci < cuts.length && cuts[ci].s <= acc + segL + 1e-9) {
          const f = segL === 0 ? 0 : (cuts[ci].s - acc) / segL;
          const px = e.poly[i][0] + (e.poly[i + 1][0] - e.poly[i][0]) * f,
            pz = e.poly[i][1] + (e.poly[i + 1][1] - e.poly[i][1]) * f;
          piece.push([px, pz]);
          newEdges.push({ a: from, b: cuts[ci].node, kind: e.kind, stepFree: e.stepFree, layer: e.layer, poly: piece });
          piece = [[px, pz]];
          from = cuts[ci].node;
          ci++;
        }
        piece.push(e.poly[i + 1]);
        acc += segL;
      }
      newEdges.push({ a: from, b: e.b, kind: e.kind, stepFree: e.stepFree, layer: e.layer, poly: piece });
    }
  }
  edges = [...edges.filter((_, i) => !removed.has(i)), ...newEdges];
  stats.edgesSplitForEntrances = removed.size;

  // entrance nodes + connector edges (the `to` for connectors is the snap node, created above)
  let connectorEdges = 0;
  const makeEntranceNode = (job: Snap['job'], atNode: number | null, x: number, z: number): number => {
    if (atNode !== null) {
      nodes[atNode].b = nodes[atNode].b ?? job.b.id;
      return atNode;
    }
    const idx = nodes.length;
    nodes.push({ x, z, b: job.b.id });
    return idx;
  };
  for (const c of connectors) {
    if (c.d < 0.3) {
      const n = makeEntranceNode(c.job, c.from, c.x, c.z);
      entranceNode.set(c.job, n);
    } else {
      const n = makeEntranceNode(c.job, null, c.ex, c.ez);
      entranceNode.set(c.job, n);
      addEdge(n, c.from, 'connector', true, [[c.ex, c.ez], [nodes[c.from].x, nodes[c.from].z]]);
      connectorEdges++;
    }
  }
  for (const [job, n] of entranceNode) {
    nodes[n].b = nodes[n].b ?? job.b.id;
    job.e.node = n;
  }
  stats.connectorEdges = connectorEdges;

  // 5. output with terrain heights
  const outNodes: GNode[] = nodes.map((n, i) => ({
    id: i,
    x: r2(n.x),
    z: r2(n.z),
    y: r2(terrain.heightAt(n.x, n.z)),
    ...(n.b ? { b: n.b } : {}),
  }));
  const outEdges: GEdge[] = edges.map((e) => {
    const mid = e.poly.slice(1, -1);
    const out: GEdge = {
      a: e.a,
      b: e.b,
      length: r2(polyLen(e.poly)),
      kind: e.kind,
      stepFree: e.stepFree,
    };
    if (e.layer) out.layer = e.layer;
    if (mid.length) out.pts = mid.flatMap(([x, z]) => [r2(x), r2(z)]);
    return out;
  });
  return { nodes: outNodes, edges: outEdges, stats };
}
