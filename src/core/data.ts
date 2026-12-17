/**
 * Data types + tolerant runtime validation/normalization for the generated campus data.
 *
 * The data pipeline writes `public/data/navgraph.json` and `public/data/buildings.json`. Small format
 * differences (key names, tuple vs object points, bare array vs `{buildings: [...]}`, missing optional
 * fields) are absorbed HERE so the rest of `src/core` only ever sees the normalized shapes below.
 *
 * Coordinates are local metres: x = east, z = south (see CLAUDE.md). Parsers never throw on a bad
 * record; they drop it and push a message into `warnings`. They throw `DataFormatError` only when the
 * whole document is unusable (e.g. no `nodes` array).
 */

import { latLonToLocal } from './geo';

export class DataFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataFormatError';
  }
}

export interface ParseResult<T> {
  data: T;
  /** Human-readable notes about dropped/repaired records. Empty when the input was clean. */
  warnings: string[];
}

// ---------------------------------------------------------------------------------------------
// Normalized types
// ---------------------------------------------------------------------------------------------

/** Edge kinds the pipeline is known to emit; any other string is passed through as-is. */
export type KnownEdgeKind = 'footway' | 'steps' | 'crossing' | 'road' | 'service' | 'connector';
export type EdgeKind = KnownEdgeKind | (string & {});

export interface NavNodeData {
  id: string;
  x: number;
  z: number;
  /** Ground height in metres. Absent when the data has no elevation. */
  y?: number;
}

export interface NavEdgeData {
  a: string;
  b: string;
  /** Walking length in metres (>= straight-line distance between a and b). */
  length: number;
  kind: EdgeKind;
  stepFree: boolean;
  /**
   * Intermediate polyline vertices between `a` and `b` as `[x0, z0, x1, z1, ...]` (the curve of the
   * path). Absent for straight edges. `NavGraph` splits curved edges at these vertices so routes
   * follow the real path instead of cutting the chord.
   */
  pts?: number[];
  /** OSM `layer` when non-zero (negative = tunnel, positive = bridge). */
  layer?: number;
}

export interface NavGraphData {
  nodes: NavNodeData[];
  edges: NavEdgeData[];
}

export interface Entrance {
  x: number;
  z: number;
  type: string;
  synthetic?: boolean;
  /**
   * Navgraph node of the door (see docs/DATA_FORMAT.md). Absent for doors that cannot be reached
   * from outside (connecting doors between joined buildings, emergency exits); routing skips those
   * when the building has any door with a node.
   */
  node?: number;
}

export interface XZ {
  x: number;
  z: number;
}

export interface Building {
  id: string;
  name: string;
  /** Official York code in upper case (e.g. "VH"), or null. */
  code: string | null;
  aliases: string[];
  /** Footprint ring as [x, z] pairs (not necessarily closed). May be empty. */
  outline: [number, number][];
  height: number;
  levels: number | null;
  buildingType: string;
  entrances: Entrance[];
  centroid: XZ;
}

// ---------------------------------------------------------------------------------------------
// Small guards
// ---------------------------------------------------------------------------------------------

type Rec = Record<string, unknown>;

function isRecord(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finiteNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function nonEmptyString(v: unknown): string | undefined {
  if (typeof v === 'string') {
    const s = v.trim();
    return s === '' ? undefined : s;
  }
  return undefined;
}

/** Ids may be numbers or strings in the JSON; normalize to string. */
function idString(v: unknown): string | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return nonEmptyString(v);
}

function firstDefined<T>(...vals: (T | undefined)[]): T | undefined {
  for (const v of vals) if (v !== undefined) return v;
  return undefined;
}

/** Reads a point from `{x, z}`, a tuple `[x, z]`, or `{lat, lon}` (projected to local metres). */
function readXZ(v: unknown): XZ | undefined {
  if (Array.isArray(v)) {
    const x = finiteNumber(v[0]);
    const z = finiteNumber(v[1]);
    return x !== undefined && z !== undefined ? { x, z } : undefined;
  }
  if (isRecord(v)) {
    const x = finiteNumber(v.x);
    const z = finiteNumber(v.z);
    if (x !== undefined && z !== undefined) return { x, z };
    const lat = finiteNumber(v.lat);
    const lon = finiteNumber(firstDefined(v.lon, v.lng));
    if (lat !== undefined && lon !== undefined) return latLonToLocal(lat, lon);
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Navgraph
// ---------------------------------------------------------------------------------------------

/** Lower-cases the kind and folds synonyms ("stairs" -> "steps"). */
export function normalizeEdgeKind(raw: unknown): EdgeKind {
  const k = (nonEmptyString(raw) ?? 'footway').toLowerCase();
  if (k === 'stairs' || k === 'step' || k === 'stair') return 'steps';
  if (k === 'path' || k === 'sidewalk' || k === 'pedestrian') return 'footway';
  return k;
}

function readBool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === 'true' || v === 'yes') return true;
  if (v === 0 || v === 'false' || v === 'no') return false;
  return undefined;
}

export function parseNavGraph(raw: unknown): ParseResult<NavGraphData> {
  if (!isRecord(raw)) throw new DataFormatError('navgraph: expected an object');
  const rawNodes = raw.nodes;
  const rawEdges = raw.edges;
  if (!Array.isArray(rawNodes)) throw new DataFormatError('navgraph: missing "nodes" array');
  if (!Array.isArray(rawEdges)) throw new DataFormatError('navgraph: missing "edges" array');

  const warnings: string[] = [];
  const nodes: NavNodeData[] = [];
  const byId = new Map<string, NavNodeData>();

  rawNodes.forEach((n, i) => {
    if (!isRecord(n)) {
      warnings.push(`node #${i}: not an object, dropped`);
      return;
    }
    const id = idString(n.id);
    const p = readXZ(n);
    if (id === undefined || p === undefined) {
      warnings.push(`node #${i}: missing id or coordinates, dropped`);
      return;
    }
    if (byId.has(id)) {
      warnings.push(`node "${id}": duplicate id, later copy dropped`);
      return;
    }
    const node: NavNodeData = { id, x: p.x, z: p.z };
    const y = finiteNumber(firstDefined(n.y, n.elevation, n.ele));
    if (y !== undefined) node.y = y;
    byId.set(id, node);
    nodes.push(node);
  });

  const edges: NavEdgeData[] = [];
  rawEdges.forEach((e, i) => {
    if (!isRecord(e)) {
      warnings.push(`edge #${i}: not an object, dropped`);
      return;
    }
    const a = idString(firstDefined(e.a, e.from, e.source, e.u));
    const b = idString(firstDefined(e.b, e.to, e.target, e.v));
    if (a === undefined || b === undefined) {
      warnings.push(`edge #${i}: missing endpoint ids, dropped`);
      return;
    }
    const na = byId.get(a);
    const nb = byId.get(b);
    if (!na || !nb) {
      warnings.push(`edge #${i} (${a}-${b}): unknown node id, dropped`);
      return;
    }
    if (a === b) {
      warnings.push(`edge #${i} (${a}-${b}): self-loop, dropped`);
      return;
    }
    const straight = Math.hypot(nb.x - na.x, nb.z - na.z);
    const given = finiteNumber(firstDefined(e.length, e.len, e.distance));
    // A* needs length >= straight-line distance to keep the Euclidean heuristic admissible.
    const length = given !== undefined && given > 0 ? Math.max(given, straight) : straight;
    const kind = normalizeEdgeKind(e.kind ?? e.type);
    const stepFree =
      readBool(firstDefined(e.stepFree, e.step_free, e.accessible)) ?? kind !== 'steps';
    const edge: NavEdgeData = { a, b, length, kind, stepFree };
    if (Array.isArray(e.pts) && e.pts.length >= 2) {
      const pts: number[] = [];
      for (let k = 0; k + 1 < e.pts.length; k += 2) {
        const x = finiteNumber(e.pts[k]);
        const z = finiteNumber(e.pts[k + 1]);
        if (x !== undefined && z !== undefined) pts.push(x, z);
      }
      if (pts.length > 0) edge.pts = pts;
    }
    const layer = finiteNumber(e.layer);
    if (layer !== undefined && layer !== 0) edge.layer = layer;
    edges.push(edge);
  });

  return { data: { nodes, edges }, warnings };
}

// ---------------------------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------------------------

function readOutline(v: unknown): [number, number][] {
  if (!Array.isArray(v) || v.length === 0) return [];
  // Tolerate a ring-of-rings (GeoJSON-style): take the first ring.
  const first = v[0];
  const isRing = Array.isArray(first) && Array.isArray(first[0]);
  const ring: unknown[] = isRing ? (first as unknown[]) : v;
  const out: [number, number][] = [];
  for (const p of ring) {
    const q = readXZ(p);
    if (q) out.push([q.x, q.z]);
  }
  return out;
}

function readEntrances(v: unknown): Entrance[] {
  if (!Array.isArray(v)) return [];
  const out: Entrance[] = [];
  for (const e of v) {
    const p = readXZ(e);
    if (!p) continue;
    const rec = isRecord(e) ? e : {};
    const entrance: Entrance = { x: p.x, z: p.z, type: nonEmptyString(rec.type) ?? 'yes' };
    if (rec.synthetic === true) entrance.synthetic = true;
    const node = finiteNumber(rec.node);
    if (node !== undefined) entrance.node = node;
    out.push(entrance);
  }
  return out;
}

function readAliases(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;|]/) : [];
  const out: string[] = [];
  for (const a of list) {
    const s = nonEmptyString(a);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

/** Area-weighted polygon centroid; falls back to the vertex mean for degenerate rings. */
export function outlineCentroid(outline: readonly (readonly [number, number])[]): XZ | undefined {
  const n = outline.length;
  if (n === 0) return undefined;
  let a2 = 0;
  let cx = 0;
  let cz = 0;
  let mx = 0;
  let mz = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = outline[i]!;
    const [x1, z1] = outline[(i + 1) % n]!;
    const cross = x0 * z1 - x1 * z0;
    a2 += cross;
    cx += (x0 + x1) * cross;
    cz += (z0 + z1) * cross;
    mx += x0;
    mz += z0;
  }
  if (Math.abs(a2) < 1e-9) return { x: mx / n, z: mz / n };
  return { x: cx / (3 * a2), z: cz / (3 * a2) };
}

function readBuilding(b: unknown, index: number, warnings: string[]): Building | undefined {
  if (!isRecord(b)) {
    warnings.push(`building #${index}: not an object, dropped`);
    return undefined;
  }
  const name = nonEmptyString(firstDefined(b.name, b.title));
  const id = idString(b.id) ?? name;
  if (id === undefined) {
    warnings.push(`building #${index}: no id or name, dropped`);
    return undefined;
  }
  const outline = readOutline(b.outline ?? b.footprint ?? b.polygon);
  const entrances = readEntrances(b.entrances);
  const centroid = readXZ(b.centroid) ?? outlineCentroid(outline) ?? entrances[0];
  if (!centroid) {
    warnings.push(`building "${id}": no centroid, outline or entrances, dropped`);
    return undefined;
  }
  const code = nonEmptyString(b.code)?.toUpperCase() ?? null;
  const height = finiteNumber(b.height) ?? 0;
  const levels = finiteNumber(firstDefined(b.levels, b.levelCount)) ?? null;
  return {
    id,
    name: name ?? code ?? id,
    code,
    aliases: readAliases(b.aliases),
    outline,
    height,
    levels,
    buildingType: nonEmptyString(firstDefined(b.buildingType, b.building_type)) ?? 'yes',
    entrances,
    centroid: { x: centroid.x, z: centroid.z },
  };
}

/** Accepts a bare array or `{ buildings: [...] }`. */
export function parseBuildings(raw: unknown): ParseResult<Building[]> {
  const list = Array.isArray(raw) ? raw : isRecord(raw) ? raw.buildings : undefined;
  if (!Array.isArray(list)) {
    throw new DataFormatError('buildings: expected an array or an object with a "buildings" array');
  }
  const warnings: string[] = [];
  const out: Building[] = [];
  const seen = new Set<string>();
  list.forEach((b, i) => {
    const building = readBuilding(b, i, warnings);
    if (!building) return;
    if (seen.has(building.id)) {
      warnings.push(`building "${building.id}": duplicate id, later copy dropped`);
      return;
    }
    seen.add(building.id);
    out.push(building);
  });
  return { data: out, warnings };
}
