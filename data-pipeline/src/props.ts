// Street furniture from OpenStreetMap: benches, street lamps, bicycle parking, waste baskets, bus stops
// (with their shelters) and subway entrances. Written to props.json (format: docs/DATA_FORMAT.md).
// OSM is sparse here, so the app adds procedural props on top; this file only holds what is mapped.
import { BBOX } from './lib/config.js';
import { project, r2, ringCentroid, type XZ } from './lib/geo.js';
import { isClosed, wayCoords, type OsmData, type Tags } from './lib/osm.js';

const sw = project(BBOX.south, BBOX.west);
const ne = project(BBOX.north, BBOX.east);
const inBox = (x: number, z: number): boolean =>
  x >= Math.min(sw.x, ne.x) && x <= Math.max(sw.x, ne.x) && z >= Math.min(sw.z, ne.z) && z <= Math.max(sw.z, ne.z);

export interface PointProp {
  x: number;
  z: number;
  /** Direction of the object's long axis, radians, `atan2(dz, dx)` folded into (−π/2, π/2]. Only for mapped lines/areas. */
  axis?: number;
}
export interface BikeRackProp extends PointProp {
  /** OSM `capacity` (bikes). */
  capacity?: number;
}
export interface BusStopProp {
  id: string;
  x: number;
  z: number;
  name?: string;
  ref?: string;
  /** `shelter=yes`. */
  shelter: boolean;
  /** `covered=yes` (under a roof that is already modelled, e.g. the Pioneer Village terminal). */
  covered: boolean;
  bench: boolean;
  bin: boolean;
}
export interface ShelterProp {
  id: string;
  x: number;
  z: number;
  axis: number;
  /** Size along and across `axis`, metres. */
  length: number;
  width: number;
}
export interface SubwayEntranceProp {
  id: string;
  x: number;
  z: number;
}
export interface PropsOut {
  benches: PointProp[];
  lamps: PointProp[];
  bikeRacks: BikeRackProp[];
  bins: PointProp[];
  busStops: BusStopProp[];
  /** Bus shelter buildings (`amenity=shelter`, `shelter_type=public_transport`); they are also in buildings.json. */
  shelters: ShelterProp[];
  subwayEntrances: SubwayEntranceProp[];
}

/** Fold an angle into (−π/2, π/2] (a bench or rack looks the same turned half a circle). */
function foldAxis(a: number): number {
  let v = a;
  while (v > Math.PI / 2) v -= Math.PI;
  while (v <= -Math.PI / 2) v += Math.PI;
  return v;
}

/** Centre and long-axis direction of a line or ring (longest segment decides the axis). */
function lineInfo(pts: XZ[]): { x: number; z: number; axis: number } {
  const closed = pts.length > 3 && pts[0]![0] === pts[pts.length - 1]![0] && pts[0]![1] === pts[pts.length - 1]![1];
  const ring = closed ? pts.slice(0, -1) : pts;
  const [cx, cz] = ring.length >= 3 ? ringCentroid(ring) : [(ring[0]![0] + ring[ring.length - 1]![0]) / 2, (ring[0]![1] + ring[ring.length - 1]![1]) / 2];
  let best = 0;
  let axis = 0;
  const n = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best) {
      best = l;
      axis = Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
  }
  return { x: cx, z: cz, axis: foldAxis(axis) };
}

const num = (v: string | undefined): number | undefined => {
  const n = parseInt(v ?? '', 10);
  return n > 0 && n < 500 ? n : undefined;
};

export function buildProps(osm: OsmData): PropsOut {
  const out: PropsOut = { benches: [], lamps: [], bikeRacks: [], bins: [], busStops: [], shelters: [], subwayEntrances: [] };
  const point = (x: number, z: number): PointProp => ({ x: r2(x), z: r2(z) });

  for (const n of osm.nodes.values()) {
    const t: Tags | undefined = n.tags;
    if (!t || !inBox(n.x, n.z)) continue;
    if (t.amenity === 'bench') out.benches.push(point(n.x, n.z));
    else if (t.highway === 'street_lamp') out.lamps.push(point(n.x, n.z));
    else if (t.amenity === 'bicycle_parking') {
      const p: BikeRackProp = point(n.x, n.z);
      const c = num(t.capacity);
      if (c) p.capacity = c;
      out.bikeRacks.push(p);
    } else if (t.amenity === 'waste_basket') out.bins.push(point(n.x, n.z));
    else if (t.railway === 'subway_entrance') out.subwayEntrances.push({ id: `n${n.id}`, x: r2(n.x), z: r2(n.z) });
    else if (t.highway === 'bus_stop') {
      const s: BusStopProp = {
        id: `n${n.id}`,
        x: r2(n.x),
        z: r2(n.z),
        shelter: t.shelter === 'yes',
        covered: t.covered === 'yes',
        bench: t.bench === 'yes',
        bin: t.bin === 'yes',
      };
      if (t.name) s.name = t.name;
      if (t.ref) s.ref = t.ref;
      out.busStops.push(s);
    }
  }

  for (const w of osm.ways.values()) {
    const t = w.tags;
    const kind = t.amenity;
    if (kind !== 'bench' && kind !== 'bicycle_parking' && kind !== 'waste_basket' && !(kind === 'shelter' && t.shelter_type === 'public_transport')) continue;
    const c = wayCoords(osm, w);
    if (!c || c.length < 2) continue;
    const info = lineInfo(c);
    if (!inBox(info.x, info.z)) continue;
    if (kind === 'bench') out.benches.push({ x: r2(info.x), z: r2(info.z), axis: r2(info.axis) });
    else if (kind === 'waste_basket') out.bins.push(point(info.x, info.z));
    else if (kind === 'bicycle_parking') {
      const p: BikeRackProp = { x: r2(info.x), z: r2(info.z) };
      if (isClosed(w) || c.length >= 3) p.axis = r2(info.axis);
      const cap = num(t.capacity);
      if (cap) p.capacity = cap;
      out.bikeRacks.push(p);
    } else {
      // Shelter building: measure along and across its long axis.
      const ring = c.slice(0, -1);
      const ca = Math.cos(info.axis);
      const sa = Math.sin(info.axis);
      let minU = Infinity;
      let maxU = -Infinity;
      let minV = Infinity;
      let maxV = -Infinity;
      for (const [x, z] of ring) {
        const u = (x - info.x) * ca + (z - info.z) * sa;
        const v = -(x - info.x) * sa + (z - info.z) * ca;
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
      }
      out.shelters.push({ id: `w${w.id}`, x: r2(info.x), z: r2(info.z), axis: r2(info.axis), length: r2(maxU - minU), width: r2(maxV - minV) });
    }
  }

  // Stable output: sort by position, then id.
  const byPos = (a: { x: number; z: number }, b: { x: number; z: number }): number => a.x - b.x || a.z - b.z;
  const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  out.benches.sort(byPos);
  out.lamps.sort(byPos);
  out.bikeRacks.sort(byPos);
  out.bins.sort(byPos);
  out.busStops.sort(byId);
  out.shelters.sort(byId);
  out.subwayEntrances.sort(byId);
  return out;
}
