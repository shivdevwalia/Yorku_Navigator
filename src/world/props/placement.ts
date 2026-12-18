/**
 * Where props go: the mapped OSM props plus deterministic procedural ones (lamps along walkways,
 * benches along walks and plazas, bike racks and bins at building entrances, bus stop signs and
 * shelters, TTC pylons at subway entrances). Pure logic: no Three.js. Everything is derived from the
 * data and `hash.ts`, so the same data always gives the same props.
 */
import { PLAYER_RADIUS } from '../../player/movement';
import {
  closestPointOnSegment,
  makeObstacle,
  pointInObstacle,
  pointInPolygon,
  type Obstacle,
} from '../collision';
import { pathHalfWidth } from '../groundLayers';
import { hash2, hashString, mulberry32 } from '../hash';
import { SpatialGrid } from '../spatialGrid';
import { makeObstructions } from '../treePlacement';
import type { LandusePolygon, NavPath } from '../worldData';
import type { Vec2 } from '../WorldQuery';
import { clearOfLines, NUDGE } from './clearOfLines';
import { makeLineIndex, propFootprint, propOutline } from './propColliders';
import type { PropsData } from './propsData';
import { isShelterBox, shelterRunOffsets } from './shelterBoxes';

export type PropKind = 'bench' | 'lamp' | 'bikeRack' | 'bin' | 'shelter' | 'sign';
export const PROP_KINDS: readonly PropKind[] = [
  'bench',
  'lamp',
  'bikeRack',
  'bin',
  'shelter',
  'sign',
];

export interface PropInstance {
  x: number;
  y: number;
  z: number;
  /** Rotation about +y (three.js): local +z faces `(sin yaw, cos yaw)` in (x, z). */
  yaw: number;
  scale: number;
  /** Stable 0..1 value: on Low quality only instances below the density are drawn. */
  rank: number;
  /** True for props taken from OpenStreetMap. */
  mapped: boolean;
}

export type PropSet = Record<PropKind, PropInstance[]>;

export interface PlaceBuilding {
  id: string;
  buildingType?: string;
  outline: Vec2[];
  named: boolean;
  area: number;
  entrances: readonly { x: number; z: number; synthetic?: boolean; type: string }[];
}

export interface PlaceInput {
  props: PropsData;
  buildings: readonly PlaceBuilding[];
  paths: readonly NavPath[];
  landuse: readonly LandusePolygon[];
  /** Height of the visible terrain mesh. */
  terrain: { meshHeightAt(x: number, z: number): number };
  /**
   * Points that must stay standable besides the entrances (the navgraph nodes). Props are moved off
   * these, the entrances and every walkway centreline (see `clearWalkLines`).
   */
  keepPoints?: readonly Vec2[];
  /** Move props off the walking lines (default true; false is for tests and measurements). */
  clearLines?: boolean;
}

/** Tunable spacing (metres) and limits. Exported for the tests. */
export const PLACEMENT = {
  lampSpacing: 28,
  benchSpacing: 60,
  plazaBenchSpacing: 38,
  /** Procedural props only within this distance of a named (campus) building outline. */
  campusRadius: 75,
  /** Distance kept from building entrances. */
  entranceClearance: 2.6,
  /** Lamps closer than this to another lamp are dropped (procedural vs mapped). */
  lampMinGap: 17,
  benchMinGap: 14,
} as const;

/** Walkway kinds that get procedural lamps and benches. */
const WALK_KINDS = new Set(['footway', 'pedestrian', 'path', 'sidewalk', 'plaza']);

class PointSet {
  private readonly grid = new Map<number, number[]>();
  private readonly pts: number[] = [];
  constructor(private readonly cell = 16) {}
  private key(cx: number, cz: number): number {
    return (cx + 8192) * 16384 + (cz + 8192);
  }
  add(x: number, z: number): void {
    const i = this.pts.length / 2;
    this.pts.push(x, z);
    const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    const l = this.grid.get(k);
    if (l) l.push(i);
    else this.grid.set(k, [i]);
  }
  /** True if a point lies within `r` of (x, z). */
  near(x: number, z: number, r: number): boolean {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c);
    const x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c);
    const z1 = Math.floor((z + r) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const l = this.grid.get(this.key(cx, cz));
        if (!l) continue;
        for (const i of l)
          if (Math.hypot(this.pts[i * 2]! - x, this.pts[i * 2 + 1]! - z) <= r) return true;
      }
    }
    return false;
  }
}

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  hw: number;
  kind: string;
}

/** Nearest ground-level path segment lookup (used to turn props towards the walkway). */
function makeSegmentIndex(paths: readonly NavPath[], kinds?: ReadonlySet<string>) {
  const segs: Seg[] = [];
  for (const p of paths) {
    if (p.layer !== 0) continue;
    if (kinds && !kinds.has(p.kind)) continue;
    const hw = pathHalfWidth(p.kind);
    for (let i = 0; i + 3 < p.pts.length; i += 2) {
      segs.push({
        ax: p.pts[i]!,
        az: p.pts[i + 1]!,
        bx: p.pts[i + 2]!,
        bz: p.pts[i + 3]!,
        hw,
        kind: p.kind,
      });
    }
  }
  const grid = new SpatialGrid(segs.length, 24);
  segs.forEach((s, i) =>
    grid.insert(
      i,
      Math.min(s.ax, s.bx),
      Math.min(s.az, s.bz),
      Math.max(s.ax, s.bx),
      Math.max(s.az, s.bz),
    ),
  );
  const scratch: number[] = [];
  return {
    /** Closest point on any indexed segment within `maxDist`, with the segment's half width. */
    nearest(
      x: number,
      z: number,
      maxDist: number,
    ): { x: number; z: number; d: number; hw: number; tx: number; tz: number } | null {
      scratch.length = 0;
      let best: { x: number; z: number; d: number; hw: number; tx: number; tz: number } | null =
        null;
      for (const i of grid.query(x - maxDist, z - maxDist, x + maxDist, z + maxDist, scratch)) {
        const s = segs[i]!;
        const c = closestPointOnSegment({ x, z }, { x: s.ax, z: s.az }, { x: s.bx, z: s.bz });
        const d = Math.hypot(x - c.x, z - c.z);
        if (d <= maxDist && (!best || d < best.d)) {
          const l = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
          best = { x: c.x, z: c.z, d, hw: s.hw, tx: (s.bx - s.ax) / l, tz: (s.bz - s.az) / l };
        }
      }
      return best;
    },
  };
}

/** Yaw (three.js) whose local +z points along (dx, dz). */
export function yawFacing(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Yaw (three.js) whose local +x runs along (tx, tz). */
export function yawAlong(tx: number, tz: number): number {
  return Math.atan2(-tz, tx);
}

/** Outward unit normal and tangent of the building edge closest to (x, z); null if none within `max`. */
function nearestWall(
  buildings: readonly PlaceBuilding[],
  x: number,
  z: number,
  max: number,
): { x: number; z: number; nx: number; nz: number; tx: number; tz: number; d: number } | null {
  let best: {
    x: number;
    z: number;
    nx: number;
    nz: number;
    tx: number;
    tz: number;
    d: number;
  } | null = null;
  for (const b of buildings) {
    const ring = b.outline;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      const c = closestPointOnSegment({ x, z }, p, q);
      const d = Math.hypot(x - c.x, z - c.z);
      if (d > max || (best && d >= best.d)) continue;
      const l = Math.hypot(q.x - p.x, q.z - p.z);
      if (l < 1e-6) continue;
      const tx = (q.x - p.x) / l;
      const tz = (q.z - p.z) / l;
      let nx = -tz;
      let nz = tx;
      // Make the normal point out of the building.
      if (pointInPolygon({ x: c.x + nx * 0.4, z: c.z + nz * 0.4 }, ring)) {
        nx = -nx;
        nz = -nz;
      }
      best = { x: c.x, z: c.z, nx, nz, tx, tz, d };
    }
  }
  return best;
}

export function emptyPropSet(): PropSet {
  return { bench: [], lamp: [], bikeRack: [], bin: [], shelter: [], sign: [] };
}

export function placeProps(input: PlaceInput): PropSet {
  const { props, paths, landuse, terrain } = input;
  // Mapped bus-shelter boxes are replaced by shelter props, so they must not count as buildings.
  const buildings = input.buildings.filter((b) => !isShelterBox(b));
  const out = emptyPropSet();
  const groundObst = makeObstructions(buildings, paths);
  const buildingObst = makeObstructions(buildings, []);
  const walkIndex = makeSegmentIndex(paths, WALK_KINDS);
  const anyIndex = makeSegmentIndex(paths);
  const roadIndex = makeSegmentIndex(paths, new Set(['road', 'service']));

  // Entrances (kept clear) and the campus mask (named buildings).
  const entrances = new PointSet(8);
  for (const b of buildings) for (const e of b.entrances) entrances.add(e.x, e.z);
  const named = buildings.filter((b) => b.named && b.area >= 150);
  const namedGrid = new SpatialGrid(named.length, 64);
  const namedBox = named.map((b) => {
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity;
    for (const p of b.outline) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    return { minX, minZ, maxX, maxZ };
  });
  namedBox.forEach((b, i) => namedGrid.insert(i, b.minX, b.minZ, b.maxX, b.maxZ));
  const campusScratch: number[] = [];
  const inCampus = (x: number, z: number): boolean => {
    const r = PLACEMENT.campusRadius;
    campusScratch.length = 0;
    for (const i of namedGrid.query(x - r, z - r, x + r, z + r, campusScratch)) {
      const bb = namedBox[i]!;
      if (x < bb.minX - r || x > bb.maxX + r || z < bb.minZ - r || z > bb.maxZ + r) continue;
      const ring = named[i]!.outline;
      for (let k = 0; k < ring.length; k++) {
        const c = closestPointOnSegment({ x, z }, ring[k]!, ring[(k + 1) % ring.length]!);
        if (Math.hypot(x - c.x, z - c.z) <= r) return true;
      }
    }
    return false;
  };

  const water = landuse.filter((l) => l.kind === 'water');
  const inWater = (x: number, z: number): boolean =>
    water.some((w) => pointInPolygon({ x, z }, w.outline));

  const add = (
    kind: PropKind,
    x: number,
    z: number,
    yaw: number,
    scale: number,
    mapped: boolean,
  ): void => {
    out[kind].push({
      x,
      z,
      y: terrain.meshHeightAt(x, z),
      yaw,
      scale,
      rank: hash2(Math.round(x * 4), Math.round(z * 4)),
      mapped,
    });
  };

  /** Procedural prop spot: clear of buildings, walkway surfaces, entrances and water. */
  const spotOk = (x: number, z: number, margin = 0.7): boolean =>
    !groundObst.blocked(x, z, margin) &&
    !entrances.near(x, z, PLACEMENT.entranceClearance) &&
    !inWater(x, z);

  /** Yaw of something that should face the nearest walkway (or a hashed direction if none is near). */
  const facingWalk = (x: number, z: number, salt: number): number => {
    const n = walkIndex.nearest(x, z, 14) ?? anyIndex.nearest(x, z, 14);
    if (n && n.d > 0.05) return yawFacing(n.x - x, n.z - z);
    return hash2(Math.round(x), Math.round(z) + salt) * Math.PI * 2;
  };

  // ---- Mapped props (OpenStreetMap) --------------------------------------------------------
  const lampPts = new PointSet();
  const benchPts = new PointSet();
  const rackPts = new PointSet();
  const binPts = new PointSet();
  const notInBuilding = (x: number, z: number): boolean => !buildingObst.blocked(x, z, 0);

  for (const l of props.lamps) {
    if (!notInBuilding(l.x, l.z)) continue;
    lampPts.add(l.x, l.z);
    // The arm reaches towards the nearest walkway or road.
    const n = anyIndex.nearest(l.x, l.z, 12);
    add(
      'lamp',
      l.x,
      l.z,
      n && n.d > 0.05
        ? yawFacing(n.x - l.x, n.z - l.z)
        : hash2(Math.round(l.x), Math.round(l.z)) * 6.28,
      1,
      true,
    );
  }
  for (const b of props.benches) {
    if (!notInBuilding(b.x, b.z)) continue;
    benchPts.add(b.x, b.z);
    let yaw = facingWalk(b.x, b.z, 1);
    if (b.axis !== undefined) {
      // Long axis along `axis`; pick the facing side that looks at the walkway.
      const yawA = -b.axis;
      const n = walkIndex.nearest(b.x, b.z, 14);
      const toward = n ? (n.x - b.x) * Math.sin(yawA) + (n.z - b.z) * Math.cos(yawA) : 1;
      yaw = toward >= 0 ? yawA : yawA + Math.PI;
    }
    add('bench', b.x, b.z, yaw, 1, true);
  }
  for (const r of props.bikeRacks) {
    if (!notInBuilding(r.x, r.z)) continue;
    rackPts.add(r.x, r.z);
    const w = nearestWall(buildings, r.x, r.z, 12);
    const yaw = r.axis !== undefined ? -r.axis : w ? yawAlong(w.tx, w.tz) : 0;
    add('bikeRack', r.x, r.z, yaw, 1, true);
  }
  for (const b of props.bins) {
    if (!notInBuilding(b.x, b.z)) continue;
    binPts.add(b.x, b.z);
    add('bin', b.x, b.z, hash2(Math.round(b.x), Math.round(b.z)) * 6.28, 1, true);
  }

  // ---- Mapped bus shelters: a run of shelter props where the OSM box was ----------------------
  for (const s of props.shelters) {
    const ax = Math.cos(s.axis);
    const az = Math.sin(s.axis);
    const yawA = -s.axis; // local +x along the axis
    const n = roadIndex.nearest(s.x, s.z, 25) ?? anyIndex.nearest(s.x, s.z, 25);
    // Open side (local +z) towards the road / walkway.
    const toward = n ? (n.x - s.x) * Math.sin(yawA) + (n.z - s.z) * Math.cos(yawA) : 1;
    const yaw = toward >= 0 ? yawA : yawA + Math.PI;
    for (const off of shelterRunOffsets(s.length)) {
      const px = s.x + ax * off;
      const pz = s.z + az * off;
      if (inWater(px, pz)) continue;
      add('shelter', px, pz, yaw, 1, true);
    }
  }

  // ---- Bus stops, shelters ------------------------------------------------------------------
  const shelterBuildingNear = (x: number, z: number): boolean =>
    props.shelters.some((s) => Math.hypot(s.x - x, s.z - z) < 14);
  for (const s of props.busStops) {
    if (!notInBuilding(s.x, s.z)) continue; // e.g. platforms under the Pioneer Village terminal roof
    const road = roadIndex.nearest(s.x, s.z, 18);
    // Pole sign at the stop, just off the kerb.
    let sx = s.x;
    let sz = s.z;
    let faceX = 0;
    let faceZ = 1;
    if (road && road.d > 0.01) {
      faceX = road.x - s.x;
      faceZ = road.z - s.z;
      const l = Math.hypot(faceX, faceZ);
      faceX /= l;
      faceZ /= l;
      const want = road.hw + 1.4;
      if (road.d < want) {
        sx = road.x - faceX * want;
        sz = road.z - faceZ * want;
      }
    } else if (road) {
      faceX = -road.tz;
      faceZ = road.tx;
    }
    if (!notInBuilding(sx, sz)) {
      sx = s.x;
      sz = s.z;
    }
    add('sign', sx, sz, yawFacing(faceX, faceZ), 1, true);
    const wantShelter = s.shelter && !s.covered && !shelterBuildingNear(s.x, s.z);
    if (wantShelter) {
      // Shelter behind the sign, parallel to the road, open side towards the road.
      const axX = road ? road.tx : 1;
      const axZ = road ? road.tz : 0;
      const along = 3.2;
      const px = sx - faceX * 1.6 + axX * along;
      const pz = sz - faceZ * 1.6 + axZ * along;
      const ok = notInBuilding(px, pz) && notInBuilding(px - faceX * 0.8, pz - faceZ * 0.8);
      const bx = ok ? px : sx - faceX * 1.6;
      const bz = ok ? pz : sz - faceZ * 1.6;
      if (notInBuilding(bx, bz)) add('shelter', bx, bz, yawFacing(faceX, faceZ), 1, true);
    } else if (s.bench && !s.covered && !benchPts.near(s.x, s.z, 6)) {
      const bx = sx - faceX * 1.4 + (road ? road.tx * 1.6 : 1.6);
      const bz = sz - faceZ * 1.4 + (road ? road.tz * 1.6 : 0);
      if (notInBuilding(bx, bz)) {
        benchPts.add(bx, bz);
        add('bench', bx, bz, yawFacing(faceX, faceZ), 1, true);
      }
    }
    if (s.bin && !binPts.near(s.x, s.z, 8)) {
      const bx = sx - faceX * 1.2 - (road ? road.tx * 1.2 : 1.2);
      const bz = sz - faceZ * 1.2 - (road ? road.tz * 1.2 : 0);
      if (notInBuilding(bx, bz)) {
        binPts.add(bx, bz);
        add('bin', bx, bz, 0, 1, true);
      }
    }
  }

  // ---- Subway entrance pylons --------------------------------------------------------------
  for (const e of props.subwayEntrances) {
    const wall = nearestWall(buildings, e.x, e.z, 8);
    let x = e.x;
    let z = e.z;
    let yaw = 0;
    if (wall) {
      // Beside the doorway, outside the wall, facing out (a pylon is easy to spot from the walkway).
      x = wall.x + wall.nx * 1.8 + wall.tx * 2.2;
      z = wall.z + wall.nz * 1.8 + wall.tz * 2.2;
      if (buildingObst.blocked(x, z, 0.3)) {
        x = wall.x + wall.nx * 1.8 - wall.tx * 2.2;
        z = wall.z + wall.nz * 1.8 - wall.tz * 2.2;
      }
      yaw = yawFacing(wall.nx, wall.nz);
    }
    if (buildingObst.blocked(x, z, 0)) continue;
    add('sign', x, z, yaw, 1.7, true);
  }

  // ---- Procedural lamps and benches along walkways -----------------------------------------
  let edgeNo = 0;
  for (const p of paths) {
    edgeNo++;
    if (p.layer !== 0 || !WALK_KINDS.has(p.kind)) continue;
    const hw = pathHalfWidth(p.kind);
    // Polyline length and positions at fractions.
    const pts = p.pts;
    const segLen: number[] = [];
    let total = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const l = Math.hypot(pts[i + 2]! - pts[i]!, pts[i + 3]! - pts[i + 1]!);
      segLen.push(l);
      total += l;
    }
    if (total < 9) continue;
    const at = (d: number): { x: number; z: number; tx: number; tz: number } => {
      let rem = d;
      for (let i = 0; i < segLen.length; i++) {
        const l = segLen[i]!;
        if (rem <= l || i === segLen.length - 1) {
          const t = l > 0 ? Math.min(1, rem / l) : 0;
          const ax = pts[i * 2]!;
          const az = pts[i * 2 + 1]!;
          const bx = pts[i * 2 + 2]!;
          const bz = pts[i * 2 + 3]!;
          const ll = l || 1;
          return {
            x: ax + (bx - ax) * t,
            z: az + (bz - az) * t,
            tx: (bx - ax) / ll,
            tz: (bz - az) / ll,
          };
        }
        rem -= l;
      }
      return { x: pts[0]!, z: pts[1]!, tx: 1, tz: 0 };
    };

    const nLamp = Math.round(total / PLACEMENT.lampSpacing);
    for (let i = 0; i < nLamp; i++) {
      const d = ((i + 0.5) / nLamp) * total;
      const c = at(d);
      const side = hash2(edgeNo, i) < 0.5 ? 1 : -1;
      const off = hw + 0.9;
      const nx = -c.tz * side;
      const nz = c.tx * side;
      const x = c.x + nx * off;
      const z = c.z + nz * off;
      if (!inCampus(x, z)) continue;
      if (lampPts.near(x, z, PLACEMENT.lampMinGap)) continue;
      if (!spotOk(x, z)) continue;
      lampPts.add(x, z);
      add('lamp', x, z, yawFacing(-nx, -nz), 1, false);
    }

    const spacing = p.kind === 'plaza' ? PLACEMENT.plazaBenchSpacing : PLACEMENT.benchSpacing;
    const nBench = Math.floor(total / spacing);
    for (let i = 0; i < nBench; i++) {
      if (hash2(edgeNo * 7 + 3, i) > 0.55) continue;
      const d = ((i + 0.5 + (hash2(edgeNo, i + 99) - 0.5) * 0.4) / nBench) * total;
      const c = at(d);
      const side = hash2(edgeNo + 11, i) < 0.5 ? 1 : -1;
      const off = hw + 1.0;
      const x = c.x - c.tz * side * off;
      const z = c.z + c.tx * side * off;
      if (!inCampus(x, z) || benchPts.near(x, z, PLACEMENT.benchMinGap)) continue;
      if (!spotOk(x, z, 0.8)) continue;
      benchPts.add(x, z);
      add('bench', x, z, yawFacing(c.tz * side, -c.tx * side), 1, false);
      // A bin beside about half of the benches.
      if (hash2(edgeNo + 21, i) < 0.5) {
        const bx = x + c.tx * 1.5;
        const bz = z + c.tz * 1.5;
        if (spotOk(bx, bz) && !binPts.near(bx, bz, 8)) {
          binPts.add(bx, bz);
          add('bin', bx, bz, 0, 1, false);
        }
      }
    }
  }

  // ---- Benches around plazas -----------------------------------------------------------------
  for (const poly of landuse) {
    if (poly.kind !== 'plaza') continue;
    const ring = poly.outline;
    const rand = mulberry32(hashString(poly.id));
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 12) continue;
      const tx = (b.x - a.x) / len;
      const tz = (b.z - a.z) / len;
      // Inward normal.
      let nx = -tz;
      let nz = tx;
      const mid = { x: (a.x + b.x) / 2 + nx * 1.5, z: (a.z + b.z) / 2 + nz * 1.5 };
      if (!pointInPolygon(mid, ring)) {
        nx = -nx;
        nz = -nz;
      }
      const n = Math.floor(len / PLACEMENT.plazaBenchSpacing);
      for (let k = 0; k < n; k++) {
        if (rand() > 0.5) continue;
        const d = ((k + 0.5) / n) * len;
        const x = a.x + tx * d + nx * 1.4;
        const z = a.z + tz * d + nz * 1.4;
        if (!inCampus(x, z) || benchPts.near(x, z, PLACEMENT.benchMinGap)) continue;
        if (!spotOk(x, z, 0.9)) continue;
        benchPts.add(x, z);
        // Face into the square.
        add('bench', x, z, yawFacing(nx, nz), 1, false);
      }
    }
  }

  // ---- Bike racks and bins at building entrances ---------------------------------------------
  for (const b of buildings) {
    if (!b.named || b.area < 250) continue;
    const real = b.entrances.filter(
      (e) => !e.synthetic && e.type !== 'emergency' && e.type !== 'exit' && e.type !== 'service',
    );
    if (real.length === 0) continue;
    const h = hash2(hashString(b.id) & 0xffff, 5);
    // Not every building gets a rack; the busier ones (more entrances) do more often.
    if (h > 0.45 + Math.min(0.4, real.length * 0.1)) continue;
    const e = real[Math.floor(hash2(hashString(b.id) & 0xffff, 9) * real.length) % real.length]!;
    const wall = nearestWall([b], e.x, e.z, 4);
    if (!wall) continue;
    if (rackPts.near(e.x, e.z, 28)) continue;
    // Rack a few metres along the wall from the door, bin on the other side.
    const tries: [number, number][] = [
      [1, 6],
      [-1, 6],
      [1, 8.5],
      [-1, 8.5],
    ];
    for (const [side, dist] of tries) {
      const x = wall.x + wall.nx * 1.5 + wall.tx * dist * side;
      const z = wall.z + wall.nz * 1.5 + wall.tz * dist * side;
      if (!spotOk(x, z, 1.0)) continue;
      rackPts.add(x, z);
      add('bikeRack', x, z, yawAlong(wall.tx, wall.tz), 1, false);
      const bx = wall.x + wall.nx * 1.2 - wall.tx * 3.2 * side;
      const bz = wall.z + wall.nz * 1.2 - wall.tz * 3.2 * side;
      if (
        hash2(hashString(b.id) & 0xffff, 13) < 0.7 &&
        spotOk(bx, bz, 0.8) &&
        !binPts.near(bx, bz, 6)
      ) {
        binPts.add(bx, bz);
        add('bin', bx, bz, 0, 1, false);
      }
      break;
    }
  }

  if (input.clearLines !== false) clearWalkLines(out, input, { buildingObst, groundObst, inWater });
  return out;
}

/** What `clearWalkLines` did: props shifted off a line, and props left on one (no free spot). */
export interface ClearStats {
  moved: number;
  stuck: number;
}

/**
 * Move every solid prop whose collider blocks a walking line (any walkway centreline the router uses,
 * a navgraph node or an entrance) the smallest distance that clears it. The new spot stays out of
 * buildings and water, off any other prop, and off walkway surfaces unless the prop already stood on
 * one (a plaza bench). Props with no free spot within `NUDGE.maxShift` stay put; `dropBlocking` then
 * drops their collider.
 */
function clearWalkLines(
  out: PropSet,
  input: PlaceInput,
  ctx: {
    buildingObst: ReturnType<typeof makeObstructions>;
    groundObst: ReturnType<typeof makeObstructions>;
    inWater: (x: number, z: number) => boolean;
  },
): ClearStats {
  const lines = makeLineIndex(
    {
      paths: input.paths,
      points: [...(input.keepPoints ?? []), ...input.buildings.flatMap((b) => b.entrances)],
    },
    PLAYER_RADIUS,
  );
  // Every solid prop's footprint, so a moved prop never lands on another one.
  const items: { kind: PropKind; i: number; ob: Obstacle }[] = [];
  for (const kind of PROP_KINDS) {
    out[kind].forEach((p, i) => items.push({ kind, i, ob: makeObstacle(propFootprint(kind, p)) }));
  }
  const pad = NUDGE.maxShift + 2;
  const grid = new SpatialGrid(items.length, 16);
  items.forEach((it, id) =>
    grid.insert(id, it.ob.minX - pad, it.ob.minZ - pad, it.ob.maxX + pad, it.ob.maxZ + pad),
  );
  const overlaps = (a: Obstacle, b: Obstacle): boolean =>
    a.minX <= b.maxX &&
    b.minX <= a.maxX &&
    a.minZ <= b.maxZ &&
    b.minZ <= a.maxZ &&
    (a.points.some((p) => pointInObstacle(p, b)) || b.points.some((p) => pointInObstacle(p, a)));
  const scratch: number[] = [];
  const stats: ClearStats = { moved: 0, stuck: 0 };
  items.forEach((it, self) => {
    const p = out[it.kind][it.i]!;
    const at = (x: number, z: number) => ({ ...p, x, z });
    const fp = (x: number, z: number) => propFootprint(it.kind, at(x, z));
    if (!lines.blocks(fp(p.x, p.z))) return;
    const onWalk = ctx.groundObst.blocked(p.x, p.z, 0);
    // Lamps keep their spacing (or at least the gap they already had).
    const lampGap = (x: number, z: number): number =>
      out.lamp.reduce(
        (m, o, j) => (j === it.i ? m : Math.min(m, Math.hypot(o.x - x, o.z - z))),
        Infinity,
      );
    const minLampGap = it.kind === 'lamp' ? Math.min(PLACEMENT.lampMinGap, lampGap(p.x, p.z)) : 0;
    const ok = (x: number, z: number): boolean => {
      if (ctx.inWater(x, z)) return false;
      if (it.kind === 'lamp' && lampGap(x, z) < minLampGap) return false;
      if (!onWalk && ctx.groundObst.blocked(x, z, 0)) return false;
      const body = propOutline(it.kind, at(x, z));
      if ([{ x, z }, ...body].some((v) => ctx.buildingObst.blocked(v.x, v.z, 0.15))) return false;
      const ob = makeObstacle(fp(x, z));
      scratch.length = 0;
      for (const id of grid.query(x, z, x, z, scratch)) {
        if (id === self) continue;
        const o = items[id]!;
        // A run of shelters stands wall to wall.
        if (it.kind === 'shelter' && o.kind === 'shelter') continue;
        if (overlaps(ob, o.ob)) return false;
      }
      return true;
    };
    const spot = clearOfLines(p.x, p.z, fp, lines, ok);
    if (!spot) {
      stats.stuck++;
      return;
    }
    out[it.kind][it.i] = {
      ...p,
      x: spot.x,
      z: spot.z,
      y: input.terrain.meshHeightAt(spot.x, spot.z),
    };
    it.ob = makeObstacle(fp(spot.x, spot.z));
    stats.moved++;
  });
  return stats;
}

export function propTotal(set: PropSet): number {
  return PROP_KINDS.reduce((n, k) => n + set[k].length, 0);
}
