/**
 * Loads and normalises the generated campus data (see docs/DATA_FORMAT.md) for the 3D world.
 *
 * Building basics go through the shared `parseBuildings` loader; this file adds the extra render
 * fields (courtyard holes, ground base height) and reads the terrain, land use, trees and the path
 * geometry of the navgraph. Everything is tolerant: bad records are dropped, unknown fields (such
 * as a future `parts` array on buildings) are ignored.
 */
import { parseBuildings } from '../core/data';
import {
  buildingVolumes as coreBuildingVolumes,
  footprintBase as coreFootprintBase,
} from '../core/walkable';
import type { Entrance } from '../core/data';
import { readPassages } from '../core/passage';
import type { Passage, PassageCut } from '../core/passage';
import { parseProps } from './props/propsData';
import type { PropsData } from './props/propsData';
import { Terrain } from './terrain';
import type { Vec2 } from './WorldQuery';

export interface Ring {
  /** Points of a ring, not closed. */
  pts: Vec2[];
}

/**
 * One part of a building (a tower on a podium, a wing with its own roof height). Optional in the
 * data (`parts` on a building); when present the parts are drawn and collided instead of the main
 * outline. `height` is the roof height above the building's base, `minHeight` lifts the part's
 * underside (overhangs); both in metres.
 */
export interface BuildingPart {
  outline: Vec2[];
  holes: Vec2[][];
  height: number;
  minHeight: number;
  /** Set on the building's own outline volume (the first of `buildingVolumes`), not on `parts`. */
  main?: boolean;
  /** Open passages cut through this volume below their clear height (see core/passage.ts). */
  cuts?: PassageCut[];
  /** The raised volume over a passage (drawn as its ceiling only; collides like an overhang). */
  lintel?: boolean;
}

export interface WorldBuilding {
  id: string;
  name: string;
  /** True when the data has a real name (not just an id fallback). */
  named: boolean;
  code: string | null;
  /** Other names people use ("Osgoode", "Subway"); searched together with the name. */
  aliases?: string[];
  buildingType: string;
  outline: Vec2[];
  holes: Vec2[][];
  height: number;
  /** Lowest ground height under the footprint; walls are extruded from here. */
  base: number;
  /** Roof height: `base + height`. */
  top: number;
  centroid: Vec2;
  /** Footprint area (m²). */
  area: number;
  entrances: Entrance[];
  /** Optional sub-volumes (see `BuildingPart`); empty when the building is a single prism. */
  parts: BuildingPart[];
  /** Open passages through the building (archways, OSM `tunnel=building_passage`); optional. */
  passages?: Passage[];
  /** Optional OSM roof tags (see DATA_FORMAT.md): raw `roof:shape`, metres, `#rrggbb`. */
  /** Positions of entrances tagged wheelchair=yes/designated (the `Entrance` loader drops the tag). */
  accessibleEntrances?: Vec2[];
  roofShape?: string | null;
  roofHeight?: number;
  roofLevels?: number;
  roofColour?: string;
  buildingColour?: string;
}

export interface LandusePolygon {
  id: string;
  kind: string;
  sport?: string;
  outline: Vec2[];
  holes: Vec2[][];
}

export interface TreePoint {
  x: number;
  z: number;
  height?: number;
  species?: string;
}

export interface NavPath {
  kind: string;
  /** Polyline in the horizontal plane: [x0, z0, x1, z1, ...]. */
  pts: number[];
  /** OSM layer (negative: tunnel, positive: bridge); 0 at ground level. */
  layer: number;
}

export interface WorldData {
  terrain: Terrain;
  buildings: WorldBuilding[];
  landuse: LandusePolygon[];
  trees: { points: TreePoint[]; woods: LandusePolygon[] };
  paths: NavPath[];
  /** Navgraph node positions (used to find a spawn point on a walkway). */
  navNodes: Vec2[];
  /** Mapped street furniture (`props.json`); optional, the world still loads without it. */
  props?: PropsData;
  /** The raw navgraph JSON, kept so routing can build its graph without fetching it twice. */
  navRaw?: unknown;
  warnings: string[];
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

function readRing(v: unknown): Vec2[] {
  const out: Vec2[] = [];
  if (!Array.isArray(v)) return out;
  for (const p of v) {
    if (Array.isArray(p)) {
      const x = num(p[0]);
      const z = num(p[1]);
      if (x !== undefined && z !== undefined) out.push({ x, z });
    } else if (isRec(p)) {
      const x = num(p.x);
      const z = num(p.z);
      if (x !== undefined && z !== undefined) out.push({ x, z });
    }
  }
  // Drop an explicit closing point if present.
  if (out.length > 1) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (a.x === b.x && a.z === b.z) out.pop();
  }
  return out;
}

function readHoles(v: unknown): Vec2[][] {
  if (!Array.isArray(v)) return [];
  return v.map(readRing).filter((r) => r.length >= 3);
}

/** Signed shoelace area (positive for rings wound as the data's outer rings). */
export function ringArea(ring: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}

/** Lowest terrain height under a footprint (sampled at the vertices and edge midpoints). */
export function footprintBase(outline: readonly Vec2[], terrain: Terrain): number {
  return coreFootprintBase(outline, (x, z) => terrain.heightAt(x, z));
}

/**
 * The volumes to draw / collide for a building: the main outline (with courtyard holes) up to
 * `height`, flagged `main`, then each `parts` entry from its `minHeight` to its own height.
 * A `building=roof` (a canopy over a walkway) is a slab raised on `canopyUnderside`. The rules
 * live in `buildingVolumes` in core/walkable.ts, which routing uses too.
 */
export function buildingVolumes(
  b: Pick<WorldBuilding, 'outline' | 'holes' | 'height' | 'parts' | 'passages'> & {
    buildingType?: string;
  },
): BuildingPart[] {
  return coreBuildingVolumes<Vec2[]>(b).map((v) => ({ ...v, holes: [...v.holes] }));
}

export function parseTerrain(meta: unknown, bin: ArrayBuffer): Terrain {
  if (!isRec(meta)) throw new Error('terrain.json: expected an object');
  const x0 = num(meta.x0);
  const z0 = num(meta.z0);
  const spacing = num(meta.spacing);
  const width = num(meta.width);
  const height = num(meta.height);
  if ([x0, z0, spacing, width, height].some((v) => v === undefined)) {
    throw new Error('terrain.json: missing x0/z0/spacing/width/height');
  }
  // `int16-le-delta` (current): centimetre integers, each stored as the difference from its left neighbour (the
  // first column: from the sample above), which gzip/brotli compress ~40% better. `int16-le`: plain centimetres.
  // Missing/`float32-le` format: raw Float32 heights (older files). `scale` = metres per unit (default 0.01).
  const format = typeof meta.format === 'string' ? meta.format : 'float32-le';
  let heights: Float32Array;
  if (format === 'int16-le' || format === 'int16-le-delta') {
    const scale = num(meta.scale) ?? 0.01;
    if (bin.byteLength % 2 !== 0) throw new Error('terrain.bin: odd byte length for int16');
    const view = new DataView(bin);
    heights = new Float32Array(bin.byteLength / 2);
    if (format === 'int16-le') {
      for (let i = 0; i < heights.length; i++) heights[i] = view.getInt16(i * 2, true) * scale;
    } else {
      const cols = width!;
      const units = new Int32Array(heights.length);
      for (let i = 0; i < units.length; i++) {
        const d = view.getInt16(i * 2, true);
        const prev = i % cols === 0 ? (i >= cols ? units[i - cols]! : 0) : units[i - 1]!;
        units[i] = prev + d;
        heights[i] = units[i]! * scale;
      }
    }
  } else {
    // Copy so the Float32Array is aligned regardless of how the buffer was produced.
    heights = new Float32Array(bin.slice(0));
  }
  return new Terrain(
    { x0: x0!, z0: z0!, spacing: spacing!, width: width!, height: height! },
    heights,
  );
}

/** Reads an optional `parts` array; malformed parts are skipped. Tolerates `minHeight` / `min_height`. */
export function readParts(v: unknown): BuildingPart[] {
  if (!Array.isArray(v)) return [];
  const out: BuildingPart[] = [];
  for (const p of v) {
    if (!isRec(p)) continue;
    const outline = readRing(p.outline);
    const height = num(p.height);
    if (outline.length < 3 || height === undefined || height <= 0.5) continue;
    out.push({
      outline,
      holes: readHoles(p.holes),
      height,
      minHeight: Math.max(0, num(p.minHeight) ?? num(p.min_height) ?? 0),
    });
  }
  return out;
}

export function parseWorldBuildings(
  raw: unknown,
  terrain: Terrain,
): {
  buildings: WorldBuilding[];
  warnings: string[];
} {
  const parsed = parseBuildings(raw);
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : isRec(raw) && Array.isArray(raw.buildings)
      ? raw.buildings
      : [];
  const holesById = new Map<string, Vec2[][]>();
  const partsById = new Map<string, BuildingPart[]>();
  const passagesById = new Map<string, Passage[]>();
  const accessibleById = new Map<string, Vec2[]>();
  const roofById = new Map<
    string,
    Pick<WorldBuilding, 'roofShape' | 'roofHeight' | 'roofLevels' | 'roofColour' | 'buildingColour'>
  >();
  for (const b of list) {
    if (!isRec(b)) continue;
    const id =
      typeof b.id === 'string' ? b.id : typeof b.id === 'number' ? String(b.id) : undefined;
    if (id !== undefined && b.holes) holesById.set(id, readHoles(b.holes));
    if (id !== undefined && b.parts) partsById.set(id, readParts(b.parts));
    if (id !== undefined && b.passages) {
      const ps = readPassages(b.passages);
      if (ps.length > 0) passagesById.set(id, ps);
    }
    if (id !== undefined && Array.isArray(b.entrances)) {
      const acc: Vec2[] = [];
      for (const e of b.entrances) {
        if (!isRec(e)) continue;
        const x = num(e.x);
        const z = num(e.z);
        if (
          x !== undefined &&
          z !== undefined &&
          (e.wheelchair === 'yes' || e.wheelchair === 'designated')
        )
          acc.push({ x, z });
      }
      if (acc.length) accessibleById.set(id, acc);
    }
    if (id !== undefined) {
      const hex = (v: unknown) =>
        typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined;
      const roof = {
        roofShape: typeof b.roofShape === 'string' ? b.roofShape : null,
        roofHeight: num(b.roofHeight),
        roofLevels: num(b.roofLevels),
        roofColour: hex(b.roofColour),
        buildingColour: hex(b.buildingColour),
      };
      if (
        roof.roofShape ||
        roof.roofHeight ||
        roof.roofLevels ||
        roof.roofColour ||
        roof.buildingColour
      )
        roofById.set(id, roof);
    }
  }
  const buildings: WorldBuilding[] = [];
  for (const b of parsed.data) {
    const outline = b.outline.map(([x, z]) => ({ x, z }));
    if (outline.length > 1) {
      const a = outline[0]!;
      const l = outline[outline.length - 1]!;
      if (a.x === l.x && a.z === l.z) outline.pop();
    }
    if (outline.length < 3) continue;
    const height = b.height > 0.5 ? b.height : 3;
    const base = footprintBase(outline, terrain);
    buildings.push({
      id: b.id,
      name: b.name,
      named: b.name !== b.id && b.name !== b.code,
      code: b.code,
      aliases: b.aliases,
      buildingType: b.buildingType,
      outline,
      holes: holesById.get(b.id) ?? [],
      height,
      base,
      top: base + height,
      centroid: b.centroid,
      area: Math.abs(ringArea(outline)),
      entrances: b.entrances,
      parts: partsById.get(b.id) ?? [],
      ...(passagesById.has(b.id) ? { passages: passagesById.get(b.id) } : {}),
      ...(accessibleById.has(b.id) ? { accessibleEntrances: accessibleById.get(b.id) } : {}),
      ...roofById.get(b.id),
    });
  }
  return { buildings, warnings: parsed.warnings };
}

export function parseLanduse(raw: unknown): LandusePolygon[] {
  const list = isRec(raw) && Array.isArray(raw.polygons) ? raw.polygons : [];
  const out: LandusePolygon[] = [];
  for (const p of list) {
    if (!isRec(p) || typeof p.kind !== 'string') continue;
    const outline = readRing(p.outline);
    if (outline.length < 3) continue;
    out.push({
      id: String(p.id ?? out.length),
      kind: p.kind,
      sport: typeof p.sport === 'string' ? p.sport : undefined,
      outline,
      holes: readHoles(p.holes),
    });
  }
  return out;
}

export function parseTrees(raw: unknown): WorldData['trees'] {
  const points: TreePoint[] = [];
  const woods: LandusePolygon[] = [];
  if (isRec(raw)) {
    if (Array.isArray(raw.points)) {
      for (const p of raw.points) {
        if (!isRec(p)) continue;
        const x = num(p.x);
        const z = num(p.z);
        if (x === undefined || z === undefined) continue;
        points.push({
          x,
          z,
          height: num(p.height),
          species: typeof p.species === 'string' ? p.species : undefined,
        });
      }
    }
    if (Array.isArray(raw.woods)) {
      for (const w of raw.woods) {
        if (!isRec(w)) continue;
        const outline = readRing(w.outline);
        if (outline.length >= 3) {
          woods.push({
            id: String(w.id ?? woods.length),
            kind: 'wood',
            outline,
            holes: readHoles(w.holes),
          });
        }
      }
    }
  }
  return { points, woods };
}

/** Path polylines (with curve points) and node positions from the navgraph. */
export function parseNavGeometry(raw: unknown): { paths: NavPath[]; nodes: Vec2[] } {
  const paths: NavPath[] = [];
  const nodes: Vec2[] = [];
  if (!isRec(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges))
    return { paths, nodes };
  const byId = new Map<string, Vec2>();
  raw.nodes.forEach((n, i) => {
    if (!isRec(n)) return;
    const x = num(n.x);
    const z = num(n.z);
    if (x === undefined || z === undefined) return;
    const p = { x, z };
    byId.set(String(n.id ?? i), p);
    nodes.push(p);
  });
  for (const e of raw.edges) {
    if (!isRec(e)) continue;
    const a = byId.get(String(e.a));
    const b = byId.get(String(e.b));
    if (!a || !b) continue;
    const pts = [a.x, a.z];
    if (Array.isArray(e.pts)) {
      for (let i = 0; i + 1 < e.pts.length; i += 2) {
        const x = num(e.pts[i]);
        const z = num(e.pts[i + 1]);
        if (x !== undefined && z !== undefined) pts.push(x, z);
      }
    }
    pts.push(b.x, b.z);
    paths.push({
      kind: typeof e.kind === 'string' ? e.kind : 'footway',
      pts,
      layer: num(e.layer) ?? 0,
    });
  }
  return { paths, nodes };
}

export type ProgressFn = (fraction: number, label: string) => void;

const DATA_FILES = [
  'terrain.json',
  'terrain.bin',
  'buildings.json',
  'landuse.json',
  'trees.json',
  'navgraph.json',
  'props.json',
];

async function fetchRetry(url: string, attempts = 3): Promise<Response> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return res;
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** Fetches every data file, reporting progress, and returns the parsed world data. */
export async function loadWorldData(
  onProgress: ProgressFn = () => {},
  baseUrl: string = `${import.meta.env.BASE_URL}data/`,
): Promise<WorldData> {
  let done = 0;
  const total = DATA_FILES.length + 1; // +1 for the parse/build step
  const step = (label: string) => onProgress(Math.min(1, done / total), label);
  step('Loading campus data…');
  const get = async <T>(file: string, read: (r: Response) => Promise<T>): Promise<T> => {
    const value = await read(await fetchRetry(baseUrl + file));
    done++;
    step(`Loaded ${file}`);
    return value;
  };
  const json = (r: Response) => r.json() as Promise<unknown>;
  const [terrainMeta, terrainBin, buildingsRaw, landuseRaw, treesRaw, navRaw, propsRaw] =
    await Promise.all([
      get('terrain.json', json),
      get('terrain.bin', (r) => r.arrayBuffer()),
      get('buildings.json', json),
      get('landuse.json', json),
      get('trees.json', json),
      get('navgraph.json', json),
      get('props.json', json).catch(() => null), // optional
    ]);
  onProgress(done / total, 'Building the campus…');
  const terrain = parseTerrain(terrainMeta, terrainBin);
  const { buildings, warnings } = parseWorldBuildings(buildingsRaw, terrain);
  const nav = parseNavGeometry(navRaw);
  onProgress(1, 'Ready');
  return {
    terrain,
    buildings,
    landuse: parseLanduse(landuseRaw),
    trees: parseTrees(treesRaw),
    paths: nav.paths,
    navNodes: nav.nodes,
    props: parseProps(propsRaw),
    navRaw,
    warnings,
  };
}
