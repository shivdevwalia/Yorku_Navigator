/**
 * Where doors, awnings, accessible signs and name plaques go (pure logic, no three.js).
 *
 * Every entrance of a building is snapped to the nearest wall segment of the drawn volumes, the
 * door faces outward, and the building's primary entrance gets an awning (main entrances and the
 * main door of larger named buildings) and a plaque with its code and name.
 */
import { solidWalls } from '../../core/passage';
import { ringArea, buildingVolumes } from '../worldData';
import type { WorldBuilding } from '../worldData';
import type { Vec2 } from '../WorldQuery';

/** Door geometry size (m) at scale 1: see `doorGeometry.ts`. */
export const DOOR_WIDTH = 1.7;
export const DOOR_HEIGHT = 2.4;
/** Plaque size (m): big enough to read at the default follow distance (WORLD-12). */
export const SIGN_WIDTH = 2.4;
export const SIGN_HEIGHT = 0.9;
/** Wall segments farther than this from an entrance are not considered. */
export const SNAP_RANGE = 7;
/** A wall must be at least this long (m) to carry a door. */
const MIN_WALL = 1.7;
/** Wall must be at least this tall (above the ground at the door) for an awning. */
const AWNING_MIN_WALL = 3.5;

export interface WallHit {
  /** Snapped position on the wall. */
  x: number;
  z: number;
  /** Outward unit normal. */
  nx: number;
  nz: number;
  /** Unit direction along the wall. */
  tx: number;
  tz: number;
  /** Distance from the segment start to the snapped point, and the segment length. */
  t: number;
  len: number;
  /** Distance from the query point to the wall. */
  dist: number;
  /** Absolute y of the top of the wall (volume roof, excluding a pitched roof). */
  wallTop: number;
}

/**
 * Nearest walls (outline and courtyard rings of the main volume) to a point, closest first. Where
 * open passages are cut through the volume, its walls are the outline minus the openings plus the
 * passage sides and dead-end walls (`solidWalls`), which stand up to the passage's clear height: a
 * door is never hung in an archway's opening, and an inner door at the end of a passage sits in
 * the passage's end wall.
 */
export function nearestWalls(b: WorldBuilding, x: number, z: number): WallHit[] {
  const hits: WallHit[] = [];
  const add = (p: Vec2, q: Vec2, nx: number, nz: number, wallTop: number) => {
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.3) return;
    const t = Math.max(0, Math.min(len, ((x - p.x) * dx + (z - p.z) * dz) / len));
    const px = p.x + (dx / len) * t;
    const pz = p.z + (dz / len) * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist > SNAP_RANGE) return;
    hits.push({ x: px, z: pz, nx, nz, tx: dx / len, tz: dz / len, t, len, dist, wallTop });
  };
  // Doors go on the building's own walls; parts (towers, rotundas) mostly sit inside or on them.
  for (const vol of buildingVolumes(b).slice(0, 1)) {
    const top = b.base + vol.height;
    if (vol.cuts && vol.cuts.length > 0) {
      const cuts = vol.cuts;
      for (const w of solidWalls(
        vol.outline,
        vol.holes,
        cuts.map((c) => c.ring),
      )) {
        const wallTop = w.cut === undefined ? top : Math.min(top, b.base + cuts[w.cut]!.clear);
        add({ x: w.ax, z: w.az }, { x: w.bx, z: w.bz }, w.nx, w.nz, wallTop);
      }
      continue;
    }
    const rings: [readonly Vec2[], 1 | -1][] = [
      [vol.outline, 1],
      ...vol.holes.map((h): [readonly Vec2[], 1 | -1] => [h, -1]),
    ];
    for (const [ring, outward] of rings) {
      const s = (ringArea(ring) >= 0 ? 1 : -1) * outward;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        if (len < 1e-9) continue;
        add(p, q, (s * (q.z - p.z)) / len, (-s * (q.x - p.x)) / len, top);
      }
    }
  }
  return hits.sort((a, c) => a.dist - c.dist);
}

export interface DoorInstance {
  buildingId: string;
  /** Door centre at the foot of the door, on the wall. */
  x: number;
  y: number;
  z: number;
  /** Rotation about y that turns local +z (out of the door) onto the wall's outward normal. */
  yaw: number;
  scale: number;
  awning: boolean;
  accessible: boolean;
  main: boolean;
}

export interface SignInstance {
  buildingId: string;
  code: string | null;
  name: string;
  /** Centre of the plaque on the wall (slightly off it). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Footprint of the building: used to thin out signs on Low. */
  area: number;
}

export interface EntrancePlan {
  doors: DoorInstance[];
  signs: SignInstance[];
}

/** Lower is more important; the best entrance of a building is its primary one. */
function entranceRank(type: string, synthetic: boolean | undefined): number {
  if (type === 'main') return 0;
  if (synthetic || type === 'synthetic') return 2;
  if (type === 'yes' || type === 'public' || type === 'home') return 1;
  if (type === 'subway') return 9;
  return 3; // service, emergency, exit, ...
}

const MINOR = new Set(['service', 'emergency', 'exit', 'subway']);

export interface PlanOptions {
  /** Ground height at a point. */
  heightAt: (x: number, z: number) => number;
  /** Building ids to leave out (drawn elsewhere, e.g. landmark buildings). */
  exclude?: ReadonlySet<string>;
}

export function planEntrances(
  buildings: readonly WorldBuilding[],
  opts: PlanOptions,
): EntrancePlan {
  const doors: DoorInstance[] = [];
  const signs: SignInstance[] = [];
  for (const b of buildings) {
    if (b.entrances.length === 0 || opts.exclude?.has(b.id)) continue;
    const order = b.entrances
      .map((e, i) => ({ e, i, rank: entranceRank(e.type, e.synthetic) }))
      .filter((o) => o.rank < 9)
      .sort((a, c) => a.rank - c.rank || a.i - c.i);
    const placed: Vec2[] = [];
    let primaryDone = false;
    for (const { e, rank } of order) {
      const walls = nearestWalls(b, e.x, e.z);
      if (walls.length === 0) continue;
      // The nearest wall that is long enough (a short one only if it is nearly as close).
      const hit = walls.find((w) => w.len >= MIN_WALL && w.dist <= walls[0]!.dist + 2) ?? walls[0]!;
      if (placed.some((p) => Math.hypot(p.x - hit.x, p.z - hit.z) < 1.4)) continue;
      const isPrimary = !primaryDone && rank < 3;
      if (isPrimary) primaryDone = true;

      // Keep the door inside the wall segment.
      const room = hit.len - DOOR_WIDTH - 0.3;
      const t =
        room > 0
          ? Math.max(DOOR_WIDTH / 2 + 0.15, Math.min(hit.len - DOOR_WIDTH / 2 - 0.15, hit.t))
          : hit.len / 2;
      const x = hit.x + hit.tx * (t - hit.t);
      const z = hit.z + hit.tz * (t - hit.t);
      const y = opts.heightAt(x + hit.nx * 0.6, z + hit.nz * 0.6) - 0.08;
      const wallH = hit.wallTop - y;
      if (wallH < 1.6) continue;
      const minor = MINOR.has(e.type);
      const accessible = (b.accessibleEntrances ?? []).some(
        (a) => Math.hypot(a.x - e.x, a.z - e.z) < 0.05,
      );
      const main = e.type === 'main' || (isPrimary && b.named && b.area >= 300);
      const scale = Math.min(main ? 1.2 : 1, Math.max(0.55, (wallH - 0.3) / (DOOR_HEIGHT + 0.2)));
      const awning = main && !minor && wallH >= AWNING_MIN_WALL && hit.len >= 3.4;
      const yaw = Math.atan2(hit.nx, hit.nz);
      doors.push({
        buildingId: b.id,
        x,
        y,
        z,
        yaw,
        scale,
        awning,
        accessible,
        main,
      });
      placed.push({ x, z });

      if (isPrimary && b.named && b.name) {
        const sign = placeSign(b, hit, t, y, scale, awning, wallH, opts.heightAt);
        if (sign) signs.push(sign);
      }
    }
  }
  return { doors, signs };
}

/** A plaque beside the door (on the side with more wall), or above it if the wall is narrow. */
function placeSign(
  b: WorldBuilding,
  hit: WallHit,
  doorT: number,
  doorY: number,
  doorScale: number,
  awning: boolean,
  wallH: number,
  heightAt: (x: number, z: number) => number,
): SignInstance | null {
  const half = (DOOR_WIDTH * doorScale) / 2;
  const gap = awning ? 0.9 : 0.5;
  const need = SIGN_WIDTH / 2 + 0.2;
  const sides = [
    { dir: 1, room: hit.len - doorT - half - gap - SIGN_WIDTH },
    { dir: -1, room: doorT - half - gap - SIGN_WIDTH },
  ].sort((a, c) => c.room - a.room);
  let tt: number;
  let yy: number;
  const best = sides[0]!;
  if (best.room >= -0.1) {
    tt = doorT + best.dir * (half + gap + SIGN_WIDTH / 2);
    yy = doorY + 1.55;
  } else if (wallH >= 4.4 && hit.len >= SIGN_WIDTH + 0.5) {
    tt = Math.max(need, Math.min(hit.len - need, doorT));
    yy = doorY + DOOR_HEIGHT * doorScale + (awning ? 1.0 : 0.6) + SIGN_HEIGHT / 2;
    if (yy + SIGN_HEIGHT / 2 > doorY + wallH - 0.1) return null;
  } else return null;
  const x = hit.x + hit.tx * (tt - hit.t) + hit.nx * 0.05;
  const z = hit.z + hit.tz * (tt - hit.t) + hit.nz * 0.05;
  // Raise on sloping ground so the plaque stays at eye level above the local terrain.
  const ground = heightAt(x + hit.nx * 0.6, z + hit.nz * 0.6) - 0.08;
  return {
    buildingId: b.id,
    code: b.code,
    name: b.name,
    x,
    y: yy + (ground - doorY),
    z,
    yaw: Math.atan2(hit.nx, hit.nz),
    area: b.area,
  };
}
