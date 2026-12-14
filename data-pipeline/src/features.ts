// landuse polygons, trees, and points of interest
import { BBOX } from './lib/config.js';
import { project, r2, ringCentroid, signedArea, type XZ } from './lib/geo.js';
import { assembleMultipolygon, isClosed, wayCoords, type OsmData, type Tags } from './lib/osm.js';

export interface LandusePoly {
  id: string;
  kind: string;
  name?: string;
  sport?: string;
  surface?: string;
  outline: XZ[];
  holes?: XZ[][];
}

const sw = project(BBOX.south, BBOX.west),
  ne = project(BBOX.north, BBOX.east);
const inBox = (x: number, z: number): boolean => x >= Math.min(sw.x, ne.x) && x <= Math.max(sw.x, ne.x) && z >= Math.min(sw.z, ne.z) && z <= Math.max(sw.z, ne.z);

/** Draw order: lower first. Consumers should paint landuse in file order. */
const KIND_ORDER = ['grass', 'scrub', 'wood', 'garden', 'plaza', 'road', 'parking', 'island', 'pitch', 'playground', 'sand', 'water'];

export function landuseKind(t: Tags): string | null {
  if (t.building) return null; // parking garages etc. are buildings
  if (t.natural === 'water' || t.water || t.waterway === 'riverbank' || t.landuse === 'basin' || t.landuse === 'reservoir') return 'water';
  if (t.leisure === 'swimming_pool') return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.natural === 'scrub' || t.natural === 'grassland' || t.natural === 'heath') return 'scrub';
  if (t.leisure === 'pitch' || t.leisure === 'track') return 'pitch';
  if (t.leisure === 'playground') return 'playground';
  if (t.leisure === 'garden') return 'garden';
  if (t.natural === 'sand' || t.sport === 'beachvolleyball') return 'sand';
  if (t.amenity === 'parking') return 'parking';
  if (t['area:highway']) return t['area:highway'] === 'traffic_island' ? 'island' : ['pedestrian', 'footway', 'cycleway', 'path'].includes(t['area:highway']) ? 'plaza' : 'road';
  if (t.highway === 'pedestrian' && t.area === 'yes') return 'plaza';
  if (t.highway === 'footway' && t.area === 'yes') return 'plaza';
  if (t.landuse === 'grass' || t.landuse === 'meadow' || t.landuse === 'village_green' || t.landuse === 'recreation_ground' || t.leisure === 'park' || t.leisure === 'common') return 'grass';
  return null;
}

export function buildLanduse(osm: OsmData): LandusePoly[] {
  const out: LandusePoly[] = [];
  const emit = (id: string, t: Tags, outer: XZ[], holes: XZ[][]): void => {
    const kind = landuseKind(t);
    if (!kind) return;
    const c = ringCentroid(outer);
    if (!inBox(c[0], c[1])) return;
    let o = outer;
    if (signedArea(o) < 0) o = [...o].reverse();
    const p: LandusePoly = { id, kind, outline: o.map(([x, z]) => [r2(x), r2(z)] as XZ) };
    if (t.name) p.name = t.name;
    if (t.sport) p.sport = t.sport;
    if (t.surface) p.surface = t.surface;
    if (holes.length) p.holes = holes.map((h) => (signedArea(h) > 0 ? [...h].reverse() : h).map(([x, z]) => [r2(x), r2(z)] as XZ));
    out.push(p);
  };
  const consumed = new Set<number>();
  for (const rel of osm.relations.values()) {
    if (rel.tags.type !== 'multipolygon' || !landuseKind(rel.tags)) continue;
    assembleMultipolygon(osm, rel).forEach((p, i) => emit(i === 0 ? `r${rel.id}` : `r${rel.id}.${i}`, rel.tags, p.outer, p.holes));
    for (const m of rel.members) if (m.type === 'way') consumed.add(m.ref);
  }
  for (const w of osm.ways.values()) {
    if (!isClosed(w) || !landuseKind(w.tags)) continue;
    const c = wayCoords(osm, w);
    if (c) emit(`w${w.id}`, w.tags, c.slice(0, -1), []);
  }
  out.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (a.id < b.id ? -1 : 1));
  return out;
}

// -------------------------------------------------------------------------------------------
export interface TreesOut {
  /** individual trees */
  points: { x: number; z: number; species?: string; height?: number }[];
  /** tree rows: polylines along which trees should be placed */
  rows: XZ[][];
  /** wooded areas (also present in landuse.json with kind "wood") */
  woods: { id: string; outline: XZ[]; holes?: XZ[][] }[];
}

export function buildTrees(osm: OsmData, landuse: LandusePoly[]): TreesOut {
  const points: TreesOut['points'] = [];
  for (const n of osm.nodes.values()) {
    if (n.tags?.natural === 'tree' && inBox(n.x, n.z)) {
      const p: TreesOut['points'][number] = { x: r2(n.x), z: r2(n.z) };
      const sp = n.tags.species ?? n.tags.genus;
      if (sp) p.species = sp;
      const h = parseFloat(n.tags.height ?? '');
      if (h > 0 && h < 60) p.height = h;
      points.push(p);
    }
  }
  const rows: XZ[][] = [];
  for (const w of osm.ways.values()) {
    if (w.tags.natural === 'tree_row') {
      const c = wayCoords(osm, w);
      if (c && c.length >= 2 && inBox(c[0][0], c[0][1])) rows.push(c.map(([x, z]) => [r2(x), r2(z)] as XZ));
    }
  }
  const woods = landuse.filter((l) => l.kind === 'wood').map((l) => ({ id: l.id, outline: l.outline, ...(l.holes ? { holes: l.holes } : {}) }));
  return { points, rows, woods };
}

// -------------------------------------------------------------------------------------------
export interface Poi {
  id: string;
  kind: string;
  name: string | null;
  x: number;
  z: number;
  ref?: string;
  operator?: string;
  openingHours?: string;
  website?: string;
  wheelchair?: string;
  capacity?: number;
  fee?: string;
  tags?: string;
}

/** Map OSM tags to a POI kind. Returns null for tags we do not surface. */
export function poiKind(t: Tags): string | null {
  if (t.railway === 'subway_entrance') return 'subway_entrance';
  if (t.amenity === 'bus_station' || (t.amenity === 'station' && t.bus === 'yes')) return 'bus_terminal';
  if (t.railway === 'station') return 'subway_station'; // the station node; its building outlines live in buildings.json
  if (t.highway === 'bus_stop') return 'bus_stop';
  if (t.amenity === 'parking' && t.parking !== 'street_side') return 'parking';
  if (t.amenity === 'parking_entrance') return null;
  if (['cafe', 'restaurant', 'fast_food', 'food_court', 'pub', 'bar', 'ice_cream'].includes(t.amenity ?? '')) return 'food';
  if (t.amenity === 'library') return 'library';
  if (t.amenity === 'toilets') return 'toilets';
  if (t.amenity === 'drinking_water') return 'water';
  if (t.amenity === 'atm' || t.amenity === 'bank') return 'bank';
  if (t.amenity === 'bicycle_rental' || t.amenity === 'bicycle_repair_station') return 'bike';
  if (t.amenity === 'pharmacy' || t.amenity === 'clinic' || t.amenity === 'doctors' || t.amenity === 'hospital') return 'health';
  if (t.amenity === 'post_office') return 'post';
  if (t.amenity === 'charging_station') return 'ev_charging';
  if (t.amenity === 'vending_machine' && /coffee|drinks|food|sweets|snacks/.test(t.vending ?? '')) return 'vending';
  if (t.tourism === 'information') return 'information';
  if (t.tourism === 'artwork') return 'artwork';
  if (t.tourism === 'gallery' || t.tourism === 'museum') return 'gallery';
  if (t.amenity === 'fire_station' || t.amenity === 'police') return 'emergency';
  if (t.amenity === 'place_of_worship') return 'worship';
  if (t.amenity === 'community_centre' || t.leisure === 'sports_centre' || t.leisure === 'fitness_centre' || t.leisure === 'ice_rink') return 'sports';
  if (t.shop) return 'shop';
  return null;
}

export function buildPois(osm: OsmData): Poi[] {
  const out: Poi[] = [];
  const seen = new Set<string>();
  const mk = (id: string, kind: string, t: Tags, x: number, z: number): Poi => {
    const p: Poi = { id, kind, name: t.name ?? null, x: r2(x), z: r2(z) };
    if (t.ref) p.ref = t.ref;
    if (t.operator) p.operator = t.operator;
    if (t.opening_hours) p.openingHours = t.opening_hours;
    if (t.website ?? t['contact:website']) p.website = t.website ?? t['contact:website'];
    if (t.wheelchair) p.wheelchair = t.wheelchair;
    if (t.capacity && parseInt(t.capacity) > 0) p.capacity = parseInt(t.capacity);
    if (t.fee) p.fee = t.fee;
    if (kind === 'food' || kind === 'shop' || kind === 'sports') p.tags = [t.amenity, t.shop, t.cuisine, t.leisure].filter(Boolean).join(';');
    return p;
  };
  for (const n of osm.nodes.values()) {
    if (!n.tags || !inBox(n.x, n.z)) continue;
    const kind = poiKind(n.tags);
    if (kind) out.push(mk(`n${n.id}`, kind, n.tags, n.x, n.z));
  }
  for (const w of osm.ways.values()) {
    const kind = poiKind(w.tags);
    if (!kind || !isClosed(w)) continue;
    // ways that are really buildings (train stations, libraries) are surfaced as POIs too, at their centroid
    const c = wayCoords(osm, w);
    if (!c) continue;
    const cen = ringCentroid(c.slice(0, -1));
    if (!inBox(cen[0], cen[1])) continue;
    out.push(mk(`w${w.id}`, kind, w.tags, cen[0], cen[1]));
  }
  for (const r of osm.relations.values()) {
    if (r.tags.type !== 'multipolygon') continue;
    const kind = poiKind(r.tags);
    if (!kind) continue;
    const parts = assembleMultipolygon(osm, r);
    if (!parts.length) continue;
    const cen = ringCentroid(parts[0].outer);
    if (inBox(cen[0], cen[1])) out.push(mk(`r${r.id}`, kind, r.tags, cen[0], cen[1]));
  }
  // drop exact duplicates (same kind/name/position)
  return out.filter((p) => {
    const k = `${p.kind}|${p.name}|${Math.round(p.x)}|${Math.round(p.z)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
