import { routableEntrances } from '../core/route';
import {
  CAMERA_COMFORT_DISTANCE,
  CAMERA_DEFAULT_DISTANCE,
  CAMERA_DEFAULT_PITCH,
  CAMERA_PIVOT_HEIGHT,
  orbitOffset,
} from '../player/cameraMath';
import { pointInPolygon } from './collision';
import type { RealWorld } from './RealWorld';
import type { NavPath, WorldBuilding } from './worldData';
import type { Vec2 } from './WorldQuery';

export interface Spawn extends Vec2 {
  /** Facing (radians, 0 = south, π/2 = east): towards the building's entrance. */
  heading: number;
}

/** The player starts this far (m) out from the entrance, measured along the outward normal. */
export const SPAWN_DISTANCE = 8;
/** Accepted distance range (m) from the entrance for the chosen walkway point. */
export const SPAWN_MIN = 5.5;
export const SPAWN_MAX = 11;
/** Path kinds a student can start on (no roads, stairs or crossings). */
const WALKABLE = new Set(['footway', 'path', 'sidewalk', 'connector', 'cycleway', 'pedestrian']);

function facing(from: Vec2, to: Vec2, fallback: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return Math.hypot(dx, dz) < 0.5 ? fallback : Math.atan2(dx, dz);
}

/** The follow camera's second occlusion ray starts this far below the pivot (as in `CameraRig`). */
const FEET_BELOW_PIVOT = 1.2;
/** Score penalty for a walkway spawn point where the follow camera has no room behind the player. */
const CRAMPED_CAMERA_PENALTY = 20;

/**
 * How far back (m) the follow camera can sit behind a player standing at `p` and facing `heading`,
 * at its default orbit (pitch and distance), before a wall, roof or canopy hides the player (from the
 * head or the feet, like `CameraRig`). `CAMERA_DEFAULT_DISTANCE` when nothing is in the way.
 */
export function cameraRoom(
  world: Pick<RealWorld, 'groundHeight' | 'cameraObstruction' | 'canopyObstruction'>,
  p: Vec2,
  heading: number,
): number {
  const y = world.groundHeight(p.x, p.z) + CAMERA_PIVOT_HEIGHT;
  const o = orbitOffset(heading + Math.PI, CAMERA_DEFAULT_PITCH, CAMERA_DEFAULT_DISTANCE);
  const head = { x: p.x, y, z: p.z };
  const far = { x: p.x + o.x, y: y + o.y, z: p.z + o.z };
  let room = CAMERA_DEFAULT_DISTANCE;
  const h = world.cameraObstruction(head, far);
  if (h !== null) room = Math.min(room, h);
  const feet = { x: p.x, y: y - FEET_BELOW_PIVOT, z: p.z };
  const f = world.cameraObstruction(feet, far);
  if (f !== null) {
    const len = Math.hypot(far.x - feet.x, far.y - feet.y, far.z - feet.z);
    room = Math.min(room, (f / len) * CAMERA_DEFAULT_DISTANCE);
  }
  const c = world.canopyObstruction(head, far);
  if (c !== null) room = Math.min(room, c);
  return room;
}

/** True when the follow camera gets a comfortable view behind a player at `p` facing `heading`. */
export function cameraHasRoom(
  world: Pick<RealWorld, 'groundHeight' | 'cameraObstruction' | 'canopyObstruction'>,
  p: Vec2,
  heading: number,
): boolean {
  return cameraRoom(world, p, heading) >= CAMERA_COMFORT_DISTANCE;
}

/** Outward unit normal of the building outline edge nearest to `p` (pointing away from the building). */
export function outwardNormal(outline: readonly Vec2[], p: Vec2): Vec2 | null {
  let best: { d: number; nx: number; nz: number } | null = null;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len2 = ex * ex + ez * ez;
    if (len2 < 1e-9) continue;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * ex + (p.z - a.z) * ez) / len2));
    const d = Math.hypot(p.x - (a.x + ex * t), p.z - (a.z + ez * t));
    if (best === null || d < best.d) {
      const len = Math.sqrt(len2);
      best = { d, nx: -ez / len, nz: ex / len };
    }
  }
  if (!best) return null;
  // Pick the side of the edge that is outside the footprint.
  const probe = { x: p.x + best.nx * 1.5, z: p.z + best.nz * 1.5 };
  return pointInPolygon(probe, outline) ? { x: -best.nx, z: -best.nz } : { x: best.nx, z: best.nz };
}

/**
 * A walkable start position in front of a building: about `SPAWN_DISTANCE` metres out from a real
 * entrance along the outward normal, snapped to the nearest walkway (not on a road, not inside any
 * building), facing the entrance. Falls back to the closest clear navgraph node, then the entrance.
 * Spots where the follow camera has room behind the player are preferred (MODE-16: a node right in
 * front of a wall put the camera straight overhead, or inside the character's head).
 */
export function findSpawn(
  buildings: readonly WorldBuilding[],
  navNodes: readonly Vec2[],
  world: RealWorld,
  code = 'VH',
  fallback: Vec2 = { x: 0, z: 0 },
  paths: readonly NavPath[] = [],
): Spawn {
  const north = Math.PI;
  const b = buildings.find((x) => x.code === code);
  if (!b) return { ...fallback, heading: north };
  // Doors reachable from outside (not connecting doors inside a neighbour), real ones first.
  const doors = routableEntrances(b.entrances);
  const real = doors.filter((e) => !e.synthetic);
  const list = real.length ? real : doors;
  // Main entrances first.
  const anchors: Vec2[] = [...list]
    .sort((p, q) => Number(q.type === 'main') - Number(p.type === 'main'))
    .map((e) => ({ x: e.x, z: e.z }));
  if (anchors.length === 0) anchors.push(b.centroid);

  const clear = (p: Vec2, radius = 1.0) => {
    const out = world.resolveCollision(p, p, radius);
    return world.buildingAt(p.x, p.z) === null && Math.hypot(out.x - p.x, out.z - p.z) < 0.05;
  };
  /** Room to take a couple of steps towards the entrance (never spawn nose to a wall), with the routing
   * clearance (0.6 m, `isFreeFor`): a node by the Vari Hall north link passed at 0.4 m but grazed a wall. */
  const roomAhead = (p: Vec2, to: Vec2) => {
    const d = Math.hypot(to.x - p.x, to.z - p.z);
    if (d < 1e-6) return true;
    for (const k of [1, 2]) {
      const t = Math.min(1, k / d);
      if (!clear({ x: p.x + (to.x - p.x) * t, z: p.z + (to.z - p.z) * t }, 0.6)) return false;
    }
    return true;
  };

  // Walkway sample points (every ~1.5 m) and navgraph nodes.
  const samples: Vec2[] = [...navNodes];
  for (const path of paths) {
    if (path.layer !== 0 || !WALKABLE.has(path.kind)) continue;
    for (let i = 0; i + 3 < path.pts.length; i += 2) {
      const x0 = path.pts[i]!;
      const z0 = path.pts[i + 1]!;
      const x1 = path.pts[i + 2]!;
      const z1 = path.pts[i + 3]!;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.5));
      for (let k = 0; k <= n; k++)
        samples.push({ x: x0 + ((x1 - x0) * k) / n, z: z0 + ((z1 - z0) * k) / n });
    }
  }

  for (const a of anchors) {
    const normal = outwardNormal(b.outline, a);
    if (!normal) continue;
    const target = { x: a.x + normal.x * SPAWN_DISTANCE, z: a.z + normal.z * SPAWN_DISTANCE };
    let best: Vec2 | null = null;
    let bestScore = Infinity;
    for (const s of samples) {
      const d = Math.hypot(s.x - a.x, s.z - a.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      const along = ((s.x - a.x) * normal.x + (s.z - a.z) * normal.z) / d; // 1 = straight out
      if (along < 0.35) continue; // beside or behind the entrance
      if (!clear(s) || !roomAhead(s, a)) continue;
      let score = Math.abs(d - SPAWN_DISTANCE) + 6 * (1 - along);
      if (score >= bestScore) continue;
      if (!cameraHasRoom(world, s, facing(s, a, north))) score += CRAMPED_CAMERA_PENALTY;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) return { x: best.x, z: best.z, heading: facing(best, a, north) };
    if (clear(target)) return { ...target, heading: facing(target, a, north) };
  }

  // Fallback: the clear navgraph node nearest to an entrance, at least SPAWN_MIN away. Nodes with room
  // to walk ahead and room for the camera behind the player come first.
  const near: { n: Vec2; a: Vec2; d: number }[] = [];
  for (const a of anchors) {
    for (const n of navNodes) {
      const d = Math.hypot(n.x - a.x, n.z - a.z);
      if (d >= SPAWN_MIN && d < 60) near.push({ n, a, d });
    }
  }
  near.sort((p, q) => p.d - q.d);
  let first: { n: Vec2; a: Vec2 } | null = null;
  let walkable: { n: Vec2; a: Vec2 } | null = null;
  for (const c of near) {
    if (!clear(c.n, 0.5)) continue;
    first ??= c;
    if (!roomAhead(c.n, c.a)) continue;
    walkable ??= c;
    if (cameraHasRoom(world, c.n, facing(c.n, c.a, north))) {
      return { x: c.n.x, z: c.n.z, heading: facing(c.n, c.a, north) };
    }
  }
  first = walkable ?? first;
  if (first) return { x: first.n.x, z: first.n.z, heading: facing(first.n, first.a, north) };
  const p = anchors.find((a) => clear(a, 0.5)) ?? fallback;
  return { x: p.x, z: p.z, heading: facing(p, b.centroid, north) };
}
