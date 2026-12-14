// Loads the raw OSM API tiles, dedupes across tiles, and exposes projected geometry helpers.
import fs from 'node:fs';
import path from 'node:path';
import { RAW_DIR } from './config.js';
import { project, type XZ } from './geo.js';

export type Tags = Record<string, string>;

export interface OsmNode {
  id: number;
  lat: number;
  lon: number;
  x: number;
  z: number;
  tags?: Tags;
}
export interface OsmWay {
  id: number;
  nodes: number[];
  tags: Tags;
}
export interface OsmMember {
  type: 'node' | 'way' | 'relation';
  ref: number;
  role: string;
}
export interface OsmRelation {
  id: number;
  members: OsmMember[];
  tags: Tags;
}
export interface OsmData {
  nodes: Map<number, OsmNode>;
  ways: Map<number, OsmWay>;
  relations: Map<number, OsmRelation>;
  stats: { files: number; rawElements: number; nodes: number; ways: number; relations: number };
}

interface RawEl {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  members?: OsmMember[];
  tags?: Tags;
}

function listJson(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f)) : [];
}

export function loadOsm(): OsmData {
  const files = [...listJson(path.join(RAW_DIR, 'osm', 'tiles')), ...listJson(path.join(RAW_DIR, 'osm', 'relations'))];
  if (files.length === 0) throw new Error('No OSM data in raw/osm — run `npm run fetch` first.');
  const nodes = new Map<number, OsmNode>();
  const ways = new Map<number, OsmWay>();
  const relations = new Map<number, OsmRelation>();
  let raw = 0;
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(f, 'utf8')) as { elements: RawEl[] };
    for (const el of j.elements) {
      raw++;
      if (el.type === 'node') {
        if (nodes.has(el.id) && !el.tags) continue;
        const { x, z } = project(el.lat!, el.lon!);
        nodes.set(el.id, { id: el.id, lat: el.lat!, lon: el.lon!, x, z, tags: el.tags });
      } else if (el.type === 'way') {
        ways.set(el.id, { id: el.id, nodes: el.nodes ?? [], tags: el.tags ?? {} });
      } else {
        relations.set(el.id, { id: el.id, members: el.members ?? [], tags: el.tags ?? {} });
      }
    }
  }
  return { nodes, ways, relations, stats: { files: files.length, rawElements: raw, nodes: nodes.size, ways: ways.size, relations: relations.size } };
}

export function wayCoords(osm: OsmData, way: OsmWay): XZ[] | null {
  const out: XZ[] = [];
  for (const id of way.nodes) {
    const n = osm.nodes.get(id);
    if (!n) return null;
    out.push([n.x, n.z]);
  }
  return out;
}

export function isClosed(way: OsmWay): boolean {
  return way.nodes.length >= 4 && way.nodes[0] === way.nodes[way.nodes.length - 1];
}

/**
 * Assemble a multipolygon relation into outer rings, each with its holes.
 * Member ways are stitched end-to-end into closed rings. Returns [] if the relation is unusable.
 */
export function assembleMultipolygon(osm: OsmData, rel: OsmRelation): { outer: XZ[]; holes: XZ[][] }[] {
  const stitch = (role: string): number[][] => {
    const segs: number[][] = [];
    for (const m of rel.members) {
      if (m.type !== 'way' || m.role !== role) continue;
      const w = osm.ways.get(m.ref);
      if (w && w.nodes.length >= 2) segs.push([...w.nodes]);
    }
    const rings: number[][] = [];
    while (segs.length) {
      let cur = segs.pop()!;
      let progressed = true;
      while (progressed && cur[0] !== cur[cur.length - 1]) {
        progressed = false;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          if (s[0] === cur[cur.length - 1]) cur = cur.concat(s.slice(1));
          else if (s[s.length - 1] === cur[cur.length - 1]) cur = cur.concat(s.slice(0, -1).reverse());
          else if (s[s.length - 1] === cur[0]) cur = s.concat(cur.slice(1));
          else if (s[0] === cur[0]) cur = s.slice().reverse().concat(cur.slice(1));
          else continue;
          segs.splice(i, 1);
          progressed = true;
          break;
        }
      }
      if (cur.length >= 4 && cur[0] === cur[cur.length - 1]) rings.push(cur);
    }
    return rings;
  };
  const toXZ = (ids: number[]): XZ[] | null => {
    const out: XZ[] = [];
    for (const id of ids.slice(0, -1)) {
      const n = osm.nodes.get(id);
      if (!n) return null;
      out.push([n.x, n.z]);
    }
    return out.length >= 3 ? out : null;
  };
  const outers = stitch('outer').map(toXZ).filter((r): r is XZ[] => !!r);
  const inners = [...stitch('inner'), ...stitch('')].map(toXZ).filter((r): r is XZ[] => !!r);
  return outers.map((outer) => ({
    outer,
    holes: inners.filter((h) => pointInPolyLoose(h[0], outer)),
  }));
}

function pointInPolyLoose(p: XZ, ring: XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
