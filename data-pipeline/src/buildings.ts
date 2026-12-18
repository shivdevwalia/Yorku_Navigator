import fs from 'node:fs';
import { BBOX, OVERRIDES_PATH } from './lib/config.js';
import { bboxOf, closestOnSegment, pointInRing, project, r2, ringCentroid, signedArea, type XZ } from './lib/geo.js';
import { assembleMultipolygon, isClosed, wayCoords, type OsmData, type Tags } from './lib/osm.js';
import { MassingIndex, type MassingPoly } from './massing.js';
import type { Terrain } from './terrain.js';

/**
 * massing        – Toronto 3D Massing footprint that matches this building (reliable match)
 * osm-height     – OSM `height` / `building:height` tag
 * osm-levels     – OSM `building:levels` x 3.5 m
 * massing-block  – massing footprint that lumps several buildings under one id (value is the block maximum): low confidence
 * override       – set in overrides.json (`height`, or `levels` x 4 m)
 * osm-parts      – OSM `building:part` ways cover most of the footprint: the base height is the lowest part, the parts carry the rest
 * default        – typical height for the OSM building type
 */
export type HeightSource = 'massing' | 'osm-height' | 'osm-levels' | 'massing-block' | 'override' | 'osm-parts' | 'default';

/** A part of a building with its own height (OSM `building:part`). Drawn on top of the building's own extrusion. */
export interface BuildingPart {
  /** OSM way id (`w123`) */
  id: string;
  outline: XZ[];
  /** top of the part above the building base, metres */
  height: number;
  /** bottom of the part above the building base (overhangs, upper volumes), metres; omitted when 0 */
  minHeight?: number;
}

export interface Entrance {
  x: number;
  z: number;
  type: string;
  synthetic: boolean;
  /** OSM node id for real entrances */
  osm?: number;
  wheelchair?: string;
  /** navgraph node id (filled in by navgraph.ts) */
  node?: number;
}

/**
 * An open passage through a building at ground level (OSM `tunnel=building_passage`: archway,
 * covered drive-through). The app cuts it out of the building below `clear` (see src/core/passage.ts).
 */
export interface BuildingPassage {
  /** OSM way id (`w123`) or the override's id */
  id: string;
  /** centre line, local metres */
  points: XZ[];
  /** metres: OSM `width`, else PASSAGE_WIDTH */
  width: number;
  /** headroom above the passage floor, metres: OSM `maxheight`, else PASSAGE_CLEAR */
  clearance: number;
  /** headroom above the building base (floor rise + clearance), metres; set by the walkable step */
  clear?: number;
}

export interface Building {
  id: string;
  name: string | null;
  code: string | null;
  aliases: string[];
  outline: XZ[];
  holes?: XZ[][];
  height: number;
  heightMax?: number;
  heightSource: HeightSource;
  /** parts with their own heights (OSM `building:part`); omitted when none are known */
  parts?: BuildingPart[];
  /** open passages through the building; omitted when none */
  passages?: BuildingPassage[];
  levels: number | null;
  buildingType: string;
  roofShape: string | null;
  /** OSM `roof:height` (metres), or `roof:levels` × 1.5 m when only levels are given; omitted when unknown */
  roofHeight?: number;
  /** OSM `roof:levels`; omitted when unknown */
  roofLevels?: number;
  /** OSM `roof:colour` as `#rrggbb`; omitted when unknown */
  roofColour?: string;
  /** OSM `building:colour` (or `colour`) as `#rrggbb`; omitted when unknown */
  buildingColour?: string;
  baseY: number;
  area: number;
  entrances: Entrance[];
  centroid: XZ;
  /** how the building was matched to a massing footprint (coverage 0..1), if any */
  massingCoverage?: number;
}

// -------------------------------------------------------------------------------------------
// Overrides
// -------------------------------------------------------------------------------------------
export interface BuildingOverride {
  match: { id?: string; name?: string };
  name?: string;
  code?: string;
  aliases?: string[];
  /** metres (marks heightSource=override) */
  height?: number;
  /** storeys; height = levels x STOREY_HEIGHT (4 m) unless `height` is also given */
  levels?: number;
  /** patch OSM `building:part` ways of this building by way id (`height` in metres or `levels`) */
  parts?: { id: string; height?: number; levels?: number; remove?: boolean }[];
  buildingType?: string;
  exclude?: boolean;
  /** real entrances missing in OSM; `note` records the evidence */
  addEntrances?: { lat: number; lon: number; type?: string; note?: string }[];
  /** OSM passages (way ids `w123`) not to cut through this building, or `["*"]` for all of them */
  removePassages?: string[];
  /** open passages missing in OSM: centre line as [lat, lon] pairs; `note` records the evidence */
  /** `clear`: headroom above the passage floor (default 3 m) */
  addPassages?: { id: string; points: [number, number][]; width?: number; clear?: number; note?: string }[];
  /** free text: basis of the override */
  note?: string;
}
/**
 * Walkway links missing in OSM (see navgraph.ts `applyAddEdges`). Only add links that exist on the ground;
 * `note` must give the evidence.
 */
export interface AddEdgeOverride {
  /** short unique name, used in logs and error messages */
  id: string;
  /** edge kind in navgraph.json (default `path`) */
  kind?: 'footway' | 'sidewalk' | 'path' | 'plaza' | 'pedestrian' | 'steps' | 'crossing' | 'connector' | 'service';
  /** default: true except for `steps` */
  stepFree?: boolean;
  /** OSM-style layer of the new edge (default 0 = ground level) */
  layer?: number;
  /** polyline as [lat, lon] pairs (at least 2). The first and last points are joined to the existing network. */
  points: [number, number][];
  /** how far (metres) an end point may be from the network before it is joined to the nearest edge (default 3) */
  snap?: number;
  /** evidence for the link */
  note?: string;
}
export interface Overrides {
  buildings: BuildingOverride[];
  addEdges?: AddEdgeOverride[];
}
export function loadOverrides(): Overrides {
  if (!fs.existsSync(OVERRIDES_PATH)) return { buildings: [] };
  return JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8')) as Overrides;
}

// -------------------------------------------------------------------------------------------
// Heights
// -------------------------------------------------------------------------------------------
/** metres of roof per `roof:levels` when no `roof:height` is given */
const ROOF_LEVEL_HEIGHT = 1.5;

const DEFAULT_HEIGHT: Record<string, number> = {
  house: 8,
  detached: 8,
  semidetached_house: 8,
  terrace: 8,
  residential: 8,
  bungalow: 5,
  garage: 3,
  garages: 3,
  carport: 3,
  shed: 3,
  hut: 3,
  cabin: 3,
  roof: 3.5,
  kiosk: 3,
  storage_tank: 3,
  greenhouse: 4,
  barn: 6,
  grandstand: 6,
  stadium: 15,
  apartments: 20,
  dormitory: 25,
  university: 12,
  college: 12,
  school: 10,
  public: 9,
  train_station: 8,
  parking: 9,
  church: 12,
  industrial: 8,
  retail: 8,
  commercial: 10,
  yes: 9,
};
const FALLBACK_HEIGHT = 9;
/** metres per storey for `levels` overrides (academic buildings have tall floors) */
const STOREY_HEIGHT = 4;
/** metres per storey for untagged-height OSM `building:levels` */
const OSM_STOREY_HEIGHT = 3.5;
/** `massing-block` heights of non-residential buildings are capped at this (m); small footprints (< 400 m²) at BLOCK_CAP_SMALL */
const BLOCK_CAP = 20;
const BLOCK_CAP_SMALL = 12;
const RESIDENTIAL_TYPES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'apartments', 'dormitory', 'residential', 'bungalow']);

export function parseMeters(v: string | undefined): number | null {
  if (!v) return null;
  const m = v.trim().match(/^(-?\d+(?:\.\d+)?)\s*(m|ft|')?$/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!(n > 0)) return null;
  return m[2] && (m[2].toLowerCase() === 'ft' || m[2] === "'") ? n * 0.3048 : n;
}

const NAMED_COLOURS: Record<string, string> = {
  white: '#ffffff', black: '#222222', grey: '#808080', gray: '#808080', silver: '#c0c0c0', lightgrey: '#d3d3d3', lightgray: '#d3d3d3',
  darkgrey: '#555555', darkgray: '#555555', red: '#c0392b', brown: '#8b5a2b', beige: '#e8d9b5', tan: '#d2b48c', cream: '#f5efd0',
  yellow: '#f0d040', orange: '#e8892a', green: '#4a9a4a', darkgreen: '#2f6b3a', teal: '#2a9d9d', blue: '#3a6fc0', lightblue: '#8ec5ee',
  navy: '#1f2f6a', purple: '#7b4aa0', pink: '#e89ab0', maroon: '#7a2a2a', bronze: '#a0703a', copper: '#b8714a', gold: '#d4af37',
};
/** OSM colour value (CSS name from the OSM list, or #rgb / #rrggbb) -> `#rrggbb`; null if not understood. */
export function parseColour(v: string | undefined): string | null {
  if (!v) return null;
  const s = v.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1]!;
    return '#' + (h.length === 3 ? h.split('').map((c) => c + c).join('') : h);
  }
  return NAMED_COLOURS[s] ?? null;
}

function parseLevels(v: string | undefined): number | null {
  if (!v) return null;
  const n = parseFloat(v);
  return n > 0 && n < 120 ? n : null;
}

/** Sample the building interior on a grid and look up massing footprints at each sample. */
function massingHeight(
  outline: XZ[],
  holes: XZ[][],
  idx: MassingIndex,
): { height: number; max: number; coverage: number; idArea: number; reliable: boolean } | null {
  const bArea0 = Math.abs(signedArea(outline)) - holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
  /** a massing polygon is trustworthy for this building if it is about the building's size (LiDAR parts) or its buildingid is (one height per id) */
  const isReliable = (m: MassingPoly): boolean =>
    m.source === 'gcc' ? m.area <= bArea0 * 2.5 + 50 : m.idArea <= bArea0 * 2.5 + 50;
  const [x0, z0, x1, z1] = bboxOf(outline);
  const area = Math.abs(signedArea(outline));
  const step = Math.max(0.75, Math.min(3, Math.sqrt(area) / 14));
  const hits: number[] = [];
  const idHits = new Map<MassingPoly, { n: number; poly: MassingPoly }>();
  let total = 0;
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let z = z0 + step / 2; z < z1; z += step) {
      if (!pointInRing(x, z, outline) || holes.some((h) => pointInRing(x, z, h))) continue;
      total++;
      const m = idx.at(x, z);
      if (m) {
        hits.push(m.height);
        const e = idHits.get(m) ?? { n: 0, poly: m };
        e.n++;
        idHits.set(m, e);
      }
    }
  if (total === 0) {
    const c = ringCentroid(outline);
    const m = idx.at(c[0], c[1]);
    return m ? { height: m.height, max: m.height, coverage: 1, idArea: m.idArea, reliable: isReliable(m) } : null;
  }
  const coverage = hits.length / total;
  if (coverage < 0.5) return null;
  hits.sort((a, b) => a - b);
  // Area-weighted median: robust against small tall protrusions (penthouses, towers on podiums).
  // The dataset sometimes gives one id (and one height: the maximum) to a whole block of buildings.
  // The match is only reliable if the dominant id's total footprint is about this building's size.
  const dom = [...idHits.values()].sort((p, q) => q.n - p.n)[0];
  const reliable = isReliable(dom.poly);
  return { height: hits[Math.floor(hits.length / 2)], max: hits[hits.length - 1], coverage, idArea: dom.poly.idArea, reliable };
}

// -------------------------------------------------------------------------------------------
// Names / codes
// -------------------------------------------------------------------------------------------
const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');

function namesFromTags(t: Tags): { name: string | null; aliases: string[]; code: string | null } {
  const name =
    t.name?.trim() || t.official_name?.trim() || t['name:en']?.trim() || t.short_name?.trim() || t['addr:housename']?.trim() || null;
  const aliasSet = new Set<string>();
  for (const k of ['alt_name', 'short_name', 'loc_name', 'official_name', 'name:en', 'old_name', 'nickname']) {
    for (const v of (t[k] ?? '').split(';')) if (v.trim()) aliasSet.add(v.trim());
  }
  let code: string | null = null;
  // York codes are 2-5 capital letters. `ref` / `short_name` sometimes carry them.
  for (const k of ['ref', 'short_name']) {
    const v = t[k]?.trim();
    if (v && /^[A-Z]{2,5}$/.test(v)) {
      code = v;
      break;
    }
  }
  if (name) aliasSet.delete(name);
  if (code) aliasSet.delete(code);
  return { name, aliases: [...aliasSet], code };
}

// -------------------------------------------------------------------------------------------
// Main
// -------------------------------------------------------------------------------------------
export function buildBuildings(osm: OsmData, massing: MassingPoly[], overrides: Overrides, terrain: Terrain): Building[] {
  const idx = new MassingIndex(massing);
  const sw = project(BBOX.south, BBOX.west),
    ne = project(BBOX.north, BBOX.east);
  const inBox = (c: XZ): boolean => c[0] >= Math.min(sw.x, ne.x) && c[0] <= Math.max(sw.x, ne.x) && c[1] >= Math.min(sw.z, ne.z) && c[1] <= Math.max(sw.z, ne.z);

  interface Raw {
    id: string;
    tags: Tags;
    outer: XZ[];
    holes: XZ[][];
    wayNodeIds: Set<number>;
  }
  const raws: Raw[] = [];
  const usedWays = new Set<number>(); // ways consumed by a building multipolygon relation

  for (const rel of osm.relations.values()) {
    if (rel.tags.type !== 'multipolygon' || !rel.tags.building || rel.tags.building === 'no') continue;
    const parts = assembleMultipolygon(osm, rel);
    parts.forEach((p, i) => {
      const ids = new Set<number>();
      for (const m of rel.members) if (m.type === 'way') osm.ways.get(m.ref)?.nodes.forEach((n) => ids.add(n));
      raws.push({ id: i === 0 ? `r${rel.id}` : `r${rel.id}.${i}`, tags: rel.tags, outer: p.outer, holes: p.holes, wayNodeIds: ids });
    });
    for (const m of rel.members) if (m.type === 'way') usedWays.add(m.ref);
  }
  for (const w of osm.ways.values()) {
    const b = w.tags.building;
    if (!b || b === 'no' || !isClosed(w)) continue;
    if (usedWays.has(w.id) && !w.tags.building) continue;
    // A way that is only an outer member of a building relation carries no tags of its own; ways with their own building tag are standalone.
    const c = wayCoords(osm, w);
    if (!c) continue;
    c.pop();
    if (c.length < 3) continue;
    raws.push({ id: `w${w.id}`, tags: w.tags, outer: c, holes: [], wayNodeIds: new Set(w.nodes) });
  }

  // OSM `building:part` ways: assign each to the smallest building that contains its centroid
  const partsByRaw = new Map<string, BuildingPart[]>();
  {
    const boxes = raws.map((r) => bboxOf(r.outer));
    const areas = raws.map((r) => Math.abs(signedArea(r.outer)));
    for (const w of osm.ways.values()) {
      const kind = w.tags['building:part'];
      if (!kind || kind === 'no' || kind === 'roof' || !isClosed(w)) continue;
      const lv = parseLevels(w.tags['building:levels']);
      const top = parseMeters(w.tags.height) ?? (lv ? lv * OSM_STOREY_HEIGHT : null);
      if (!top) continue;
      const c = wayCoords(osm, w);
      if (!c) continue;
      c.pop();
      if (c.length < 3) continue;
      const cen = ringCentroid(c);
      let best = -1;
      for (let i = 0; i < raws.length; i++) {
        const bx = boxes[i]!;
        if (cen[0] < bx[0] || cen[0] > bx[2] || cen[1] < bx[1] || cen[1] > bx[3]) continue;
        if ((best < 0 || areas[i]! < areas[best]!) && pointInRing(cen[0], cen[1], raws[i]!.outer)) best = i;
      }
      if (best < 0) continue;
      const minLv = parseLevels(w.tags['building:min_level']);
      const minH = parseMeters(w.tags.min_height) ?? (minLv ? minLv * OSM_STOREY_HEIGHT : 0);
      const outline = signedArea(c) < 0 ? [...c].reverse() : c;
      const part: BuildingPart = { id: `w${w.id}`, outline: outline.map(([x, z]) => [r2(x), r2(z)] as XZ), height: r2(top) };
      if (minH > 0) part.minHeight = r2(minH);
      const key = raws[best]!.id;
      partsByRaw.set(key, [...(partsByRaw.get(key) ?? []), part]);
    }
  }

  // Entrance nodes: index on a coarse grid
  interface EntNode {
    id: number;
    x: number;
    z: number;
    type: string;
    wheelchair?: string;
    subway: boolean;
  }
  const entNodes: EntNode[] = [];
  for (const n of osm.nodes.values()) {
    const t = n.tags;
    if (!t) continue;
    if (t.entrance || t.railway === 'subway_entrance') {
      entNodes.push({ id: n.id, x: n.x, z: n.z, type: t.entrance ?? 'subway', wheelchair: t.wheelchair, subway: t.railway === 'subway_entrance' });
    }
  }

  // Surveyed entrance nodes that sit 3-6 m off every outline (mapped slightly outside the wall): attach to the nearest building
  const ringDist = (ring: XZ[], x: number, z: number): number => {
    let d = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!,
        c = ring[(i + 1) % ring.length]!;
      if (x < Math.min(a[0], c[0]) - 6 || x > Math.max(a[0], c[0]) + 6 || z < Math.min(a[1], c[1]) - 6 || z > Math.max(a[1], c[1]) + 6) continue;
      d = Math.min(d, closestOnSegment(x, z, a[0], a[1], c[0], c[1]).d);
    }
    return d;
  };
  const looseEntrance = new Map<number, string>(); // entrance node id -> raw building id
  for (const e of entNodes) {
    if (e.subway) continue;
    let best: { id: string; d: number } | null = null;
    for (const r of raws) {
      const d = ringDist(r.outer, e.x, e.z);
      if (d <= 3) {
        best = null;
        break;
      }
      if (d <= 6 && (!best || d < best.d)) best = { id: r.id, d };
    }
    if (best) looseEntrance.set(e.id, best.id);
  }

  const ov = overrides.buildings;
  const byId = new Map<string, BuildingOverride[]>();
  const byName = new Map<string, BuildingOverride[]>();
  for (const o of ov) {
    if (o.match.id) byId.set(o.match.id, [...(byId.get(o.match.id) ?? []), o]);
    if (o.match.name) byName.set(norm(o.match.name), [...(byName.get(norm(o.match.name)) ?? []), o]);
  }

  // open passages through buildings (tunnel=building_passage)
  const passageWays: BuildingPassage[] = [];
  for (const w of osm.ways.values()) {
    if (w.tags.tunnel !== 'building_passage') continue;
    const pts = w.nodes.map((n) => osm.nodes.get(n)).filter((n): n is NonNullable<typeof n> => !!n);
    if (pts.length < 2) continue;
    passageWays.push({
      id: `w${w.id}`,
      points: pts.map((n) => [r2(n.x), r2(n.z)] as XZ),
      width: r2(parseMeters(w.tags.width) ?? PASSAGE_WIDTH),
      clearance: r2(parseMeters(w.tags.maxheight) ?? PASSAGE_CLEAR),
    });
  }
  passageWays.sort((a, c) => (a.id < c.id ? -1 : 1));

  const out: Building[] = [];
  for (const r of raws) {
    let outer = r.outer;
    let holes = r.holes;
    if (signedArea(outer) < 0) outer = [...outer].reverse();
    holes = holes.map((h) => (signedArea(h) > 0 ? [...h].reverse() : h));
    const centroid = ringCentroid(outer);
    if (!inBox(centroid)) continue;
    const area = Math.abs(signedArea(outer)) - holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
    if (area < 4) continue; // slivers / mapping noise

    const t = r.tags;
    const { name, aliases, code } = namesFromTags(t);
    const levels = parseLevels(t['building:levels']);
    let buildingType = t.building === 'yes' && t.amenity === 'shelter' ? 'shelter' : t.building!;

    const roofLevels = parseLevels(t['roof:levels']);
    const roofHeight = parseMeters(t['roof:height']) ?? (roofLevels ? roofLevels * ROOF_LEVEL_HEIGHT : null);
    const roofColour = parseColour(t['roof:colour']);
    const buildingColour = parseColour(t['building:colour'] ?? t.colour);
    const b: Building = {
      id: r.id,
      name,
      code,
      aliases,
      outline: outer.map(([x, z]) => [r2(x), r2(z)] as XZ),
      height: 0,
      heightSource: 'default',
      levels,
      buildingType,
      roofShape: t['roof:shape'] ?? null,
      ...(roofHeight ? { roofHeight: r2(roofHeight) } : {}),
      ...(roofLevels ? { roofLevels } : {}),
      ...(roofColour ? { roofColour } : {}),
      ...(buildingColour ? { buildingColour } : {}),
      baseY: 0,
      area: Math.round(area),
      entrances: [],
      centroid: [r2(centroid[0]), r2(centroid[1])],
    };
    if (holes.length) b.holes = holes.map((h) => h.map(([x, z]) => [r2(x), r2(z)] as XZ));

    // base elevation: lowest terrain sample around the outline
    let baseY = Infinity;
    for (const [x, z] of outer) baseY = Math.min(baseY, terrain.heightAt(x, z));
    b.baseY = r2(baseY);

    // height cascade: massing -> OSM height -> levels*3.5 -> default by type
    const mh = massingHeight(outer, holes, idx);
    const osmH = parseMeters(t.height) ?? parseMeters(t['building:height']);
    if (mh?.reliable) {
      b.height = r2(mh.height);
      b.heightSource = 'massing';
      b.massingCoverage = Math.round(mh.coverage * 100) / 100;
      if (mh.max - mh.height > 1.5) b.heightMax = r2(mh.max);
    } else if (osmH) {
      b.height = r2(osmH);
      b.heightSource = 'osm-height';
    } else if (levels) {
      b.height = r2(levels * OSM_STOREY_HEIGHT);
      b.heightSource = 'osm-levels';
    } else if (mh) {
      // The block maximum is wildly high for the low buildings in a block (colleges at 44 m): cap non-residential ones
      const capped = RESIDENTIAL_TYPES.has(buildingType) ? mh.height : Math.min(mh.height, area < 400 ? BLOCK_CAP_SMALL : BLOCK_CAP);
      b.height = r2(capped);
      b.heightSource = 'massing-block';
      b.massingCoverage = Math.round(mh.coverage * 100) / 100;
    } else {
      b.height = DEFAULT_HEIGHT[buildingType] ?? FALLBACK_HEIGHT;
      b.heightSource = 'default';
    }

    // entrances: OSM entrance nodes on / within 3 m of the outline (subway entrances: 15 m for stations)
    const rings = [outer, ...holes];
    for (const e of entNodes) {
      const reach = e.subway ? (t.building === 'train_station' ? 15 : 0) : looseEntrance.get(e.id) === r.id ? 6 : 3;
      if (reach === 0) continue;
      let d = Infinity;
      for (const ring of rings)
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            c = ring[(i + 1) % ring.length];
          // cheap reject
          if (e.x < Math.min(a[0], c[0]) - reach || e.x > Math.max(a[0], c[0]) + reach || e.z < Math.min(a[1], c[1]) - reach || e.z > Math.max(a[1], c[1]) + reach) continue;
          d = Math.min(d, closestOnSegment(e.x, e.z, a[0], a[1], c[0], c[1]).d);
        }
      if (d <= reach) b.entrances.push({ x: r2(e.x), z: r2(e.z), type: e.type, synthetic: false, osm: e.id, ...(e.wheelchair ? { wheelchair: e.wheelchair } : {}) });
    }

    // overrides
    const matches = [...(byId.get(r.id) ?? []), ...(name ? byName.get(norm(name)) ?? [] : [])];
    let excluded = false;
    let dropParts = false;
    const partList: BuildingPart[] = (partsByRaw.get(r.id) ?? []).map((p) => ({ ...p }));
    for (const o of matches) {
      if (o.exclude) excluded = true;
      if (o.name) {
        if (b.name && b.name !== o.name) b.aliases.push(b.name);
        b.name = o.name;
      }
      if (o.code) b.code = o.code;
      if (o.aliases) b.aliases.push(...o.aliases);
      if (o.height || o.levels) {
        b.height = o.height ?? o.levels! * STOREY_HEIGHT;
        b.heightSource = 'override';
        if (!o.parts) dropParts = true;
      }
      if (o.parts) {
        for (const po of o.parts) {
          const i = partList.findIndex((p) => p.id === po.id);
          if (po.remove) {
            if (i >= 0) partList.splice(i, 1);
            continue;
          }
          const hh = po.height ?? (po.levels ? po.levels * STOREY_HEIGHT : undefined);
          if (hh && i >= 0) partList[i]!.height = r2(hh);
        }
      }
      if (o.buildingType) b.buildingType = o.buildingType;
      for (const e of o.addEntrances ?? []) {
        const p = project(e.lat, e.lon);
        b.entrances.push({ x: r2(p.x), z: r2(p.z), type: e.type ?? 'yes', synthetic: false });
      }
    }
    if (excluded) continue;
    // passages: OSM ones that run through the outline (minus removePassages), plus addPassages
    {
      const removed = new Set(matches.flatMap((o) => o.removePassages ?? []));
      const list = removed.has('*') ? [] : passageWays.filter((p) => !removed.has(p.id) && crossesRing(p.points, outer));
      for (const o of matches)
        for (const a of o.addPassages ?? []) {
          list.push({
            id: a.id,
            points: a.points.map(([lat, lon]) => {
              const q = project(lat, lon);
              return [r2(q.x), r2(q.z)] as XZ;
            }),
            width: r2(a.width ?? PASSAGE_WIDTH),
            clearance: r2(a.clear ?? PASSAGE_CLEAR),
          });
        }
      if (list.length) b.passages = list.map((p) => ({ ...p, points: p.points.map((q) => [...q] as XZ) }));
    }
    // parts: if they cover most of a building of unknown height, the lowest big part is the base height; only taller parts are kept
    if (!dropParts && partList.length) {
      let base = b.height;
      if (b.heightSource === 'massing-block' || b.heightSource === 'default') {
        const flat = partList.filter((p) => !p.minHeight);
        const pa = (p: BuildingPart): number => Math.abs(signedArea(p.outline));
        const covered = flat.reduce((acc, p) => acc + pa(p), 0);
        if (covered >= 0.5 * area) {
          base = Math.min(...flat.filter((p) => pa(p) >= 0.1 * covered).map((p) => p.height));
          b.height = r2(base);
          b.heightSource = 'osm-parts';
        }
      }
      const kept = partList.filter((p) => p.height > base + 1.5 || (p.minHeight ?? 0) > 0).sort((p, q) => (p.id < q.id ? -1 : 1));
      if (kept.length) {
        b.parts = kept;
        const top = Math.max(...kept.map((p) => p.height));
        if (top - b.height > 1.5) b.heightMax = r2(top);
      }
    }
    // dedupe aliases (case-insensitive), never repeat name/code
    const seen = new Set<string>([norm(b.name ?? ''), norm(b.code ?? '')]);
    b.aliases = b.aliases.filter((a) => {
      const k = norm(a);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    out.push(b);
  }
  out.sort((a, b) => (a.id < b.id ? -1 : 1));
  return out;
}

/** Default width / clear height of a passage (same values as src/core/passage.ts). */
const PASSAGE_WIDTH = 3;
const PASSAGE_CLEAR = 3;

/** True when a polyline runs inside the ring anywhere (sampled every 0.5 m). */
function crossesRing(line: XZ[], ring: XZ[]): boolean {
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i]!;
    const [bx, bz] = line[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      if (pointInRing(ax + (bx - ax) * t, az + (bz - az) * t, ring)) return true;
    }
  }
  return false;
}
