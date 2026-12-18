/**
 * Collision for the solid props: lamp posts, the back wall of bus shelters (you can step in from the
 * open front), benches, bike racks, bins, pole signs and tree trunks. They are handed to `RealWorld`
 * as low "buildings" that do not block the camera (a thin post must not make the camera jump).
 * Tree canopies are separate camera-only spheres (`treeCanopies`): the follow camera rises over
 * them instead of sitting inside the leaves.
 */
import { closestPointOnSegment, makeObstacle, pushOutOfObstacle } from '../collision';
import type { Canopy, SolidBuilding } from '../RealWorld';
import { SpatialGrid } from '../spatialGrid';
import type { TreeInstance } from '../treePlacement';
import type { Vec2 } from '../WorldQuery';
import type { PropInstance, PropKind, PropSet } from './placement';

/** Half size of the lamp post footprint (m). */
export const LAMP_HALF = 0.22;
/** Shelter back wall, in the prop's local frame: along x ±`SHELTER_HALF_LENGTH`, z around `SHELTER_BACK_Z`. */
export const SHELTER_HALF_LENGTH = 1.75;
export const SHELTER_BACK_Z = -0.75;
export const SHELTER_BACK_HALF = 0.18;
/** Shelter roof slab (local frame), matching `propGeometry.ts`: 3.7 × 1.9 m at 2.4–2.5 m. */
export const SHELTER_ROOF = { cz: 0.1, hx: 1.85, hz: 0.95, bottom: 2.4, top: 2.5 } as const;
/** Bench footprint (local frame): seat 1.7 m long, legs and back from z −0.23 to +0.3. */
export const BENCH = { cz: 0.03, hx: 0.85, hz: 0.27 } as const;
/** Bike rack footprint (local frame): 1.7 m rail on a 0.5 m deep base. */
export const BIKE_RACK = { hx: 0.85, hz: 0.25 } as const;
/** Bin radius (m, lid). */
export const BIN_RADIUS = 0.3;
/** Pole sign radius (m, before the prop's scale; a TTC pylon is a sign scaled 1.7). */
export const SIGN_RADIUS = 0.1;
/** Tree trunk collision radius per unit of tree scale (the mesh trunk is 0.22 m at the base). */
export const TRUNK_RADIUS = 0.22;
/**
 * Collision tops for low props: anything below `MIN_SOLID_HEIGHT` (2.2 m) is ignored by `RealWorld`,
 * so short props report a nominal 2.5 m (the top is only used for camera hits, which these skip).
 */
const LOW_PROP_TOP = 2.5;

function rect(
  p: Pick<PropInstance, 'x' | 'z' | 'yaw' | 'scale'>,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
): Vec2[] {
  // Local (x, z) → world: x' = x·cos + z·sin, z' = −x·sin + z·cos (rotation about +y by yaw).
  const c = Math.cos(p.yaw) * p.scale;
  const s = Math.sin(p.yaw) * p.scale;
  const corner = (lx: number, lz: number): Vec2 => ({
    x: p.x + lx * c + lz * s,
    z: p.z - lx * s + lz * c,
  });
  return [
    corner(cx - hx, cz - hz),
    corner(cx + hx, cz - hz),
    corner(cx + hx, cz + hz),
    corner(cx - hx, cz + hz),
  ];
}

/** A regular hexagon around (x, z) with circumradius `r` (a cheap round post). */
export function hexagon(x: number, z: number, r: number): Vec2[] {
  const out: Vec2[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    out.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r });
  }
  return out;
}

type Placed = Pick<PropInstance, 'x' | 'z' | 'yaw' | 'scale'>;

/** The outline a prop blocks walking with (a shelter's back wall; the open front can be stepped into). */
export function propFootprint(kind: PropKind, p: Placed): Vec2[] {
  switch (kind) {
    case 'lamp':
      return rect(p, 0, 0, LAMP_HALF, LAMP_HALF);
    case 'shelter':
      return rect(p, 0, SHELTER_BACK_Z, SHELTER_HALF_LENGTH, SHELTER_BACK_HALF);
    case 'bench':
      return rect(p, 0, BENCH.cz, BENCH.hx, BENCH.hz);
    case 'bikeRack':
      return rect(p, 0, 0, BIKE_RACK.hx, BIKE_RACK.hz);
    case 'bin':
      return hexagon(p.x, p.z, BIN_RADIUS * p.scale);
    case 'sign':
      return hexagon(p.x, p.z, SIGN_RADIUS * p.scale);
  }
}

/** The whole ground plan of a prop as drawn (a shelter's roof covers its open front too). */
export function propOutline(kind: PropKind, p: Placed): Vec2[] {
  return kind === 'shelter'
    ? rect(p, 0, SHELTER_ROOF.cz, SHELTER_ROOF.hx, SHELTER_ROOF.hz)
    : propFootprint(kind, p);
}

/** Solid props as `RealWorld` obstacles. Ids start with `prop:` so they are never mistaken for buildings. */
export function propColliders(
  set: Pick<PropSet, 'lamp' | 'shelter'> &
    Partial<Pick<PropSet, 'bench' | 'bikeRack' | 'bin' | 'sign'>>,
): SolidBuilding[] {
  const out: SolidBuilding[] = [];
  set.lamp.forEach((p, i) => {
    out.push({
      id: `prop:lamp:${i}`,
      outline: propFootprint('lamp', p),
      top: p.y + 4.6,
      blocksCamera: false,
    });
  });
  set.shelter.forEach((p, i) => {
    out.push({
      id: `prop:shelter:${i}`,
      outline: propFootprint('shelter', p),
      top: p.y + 3,
      blocksCamera: false,
    });
    // The roof: overhead, so it never blocks walking, but the camera must not look through it
    // (seen from above it hid the player at the Ross spawn).
    out.push({
      id: `prop:shelterRoof:${i}`,
      outline: rect(p, 0, SHELTER_ROOF.cz, SHELTER_ROOF.hx, SHELTER_ROOF.hz),
      bottom: p.y + SHELTER_ROOF.bottom * p.scale,
      top: p.y + SHELTER_ROOF.top * p.scale,
    });
  });
  set.bench?.forEach((p, i) => {
    out.push({
      id: `prop:bench:${i}`,
      outline: propFootprint('bench', p),
      top: p.y + LOW_PROP_TOP,
      blocksCamera: false,
    });
  });
  set.bikeRack?.forEach((p, i) => {
    out.push({
      id: `prop:bikeRack:${i}`,
      outline: propFootprint('bikeRack', p),
      top: p.y + LOW_PROP_TOP,
      blocksCamera: false,
    });
  });
  set.bin?.forEach((p, i) => {
    out.push({
      id: `prop:bin:${i}`,
      outline: propFootprint('bin', p),
      top: p.y + LOW_PROP_TOP,
      blocksCamera: false,
    });
  });
  set.sign?.forEach((p, i) => {
    out.push({
      id: `prop:sign:${i}`,
      outline: propFootprint('sign', p),
      top: p.y + 2.7 * p.scale,
      blocksCamera: false,
    });
  });
  return out;
}

/** Door awning slab (door's local frame, +z out of the wall), matching `entrances/doorGeometry.ts`. */
export const AWNING = { hx: 1.65, z0: 0, z1: 1.6, bottom: 2.4, top: 2.7 } as const;

/**
 * Door awnings as overhead obstacles: they never block walking (they hang above head height) but the
 * camera must not look through them (seen from above, one hid the player at the Ross spawn).
 */
export function awningColliders(
  doors: readonly {
    x: number;
    y: number;
    z: number;
    yaw: number;
    scale: number;
    awning: boolean;
  }[],
): SolidBuilding[] {
  const out: SolidBuilding[] = [];
  doors.forEach((d, i) => {
    if (!d.awning) return;
    out.push({
      id: `prop:awning:${i}`,
      outline: rect(d, 0, (AWNING.z0 + AWNING.z1) / 2, AWNING.hx, (AWNING.z1 - AWNING.z0) / 2),
      bottom: d.y + AWNING.bottom * d.scale,
      top: d.y + AWNING.top * d.scale,
    });
  });
  return out;
}

/** Tree trunks as `RealWorld` obstacles (small hexagons; the canopy never blocks walking). */
export function treeColliders(trees: readonly TreeInstance[]): SolidBuilding[] {
  return trees.map((t, i) => ({
    id: `prop:tree:${i}`,
    outline: hexagon(t.x, t.z, TRUNK_RADIUS * t.scale),
    top: t.y + 3 * t.scale,
    blocksCamera: false,
  }));
}

/**
 * Camera-only canopy spheres for each tree, matching the tree meshes (`treeGeometry.ts`) a little
 * inside their outline: round (main blob + side blob), conifer (one sphere round the cones), oval (two
 * spheres stacked).
 */
export function treeCanopies(trees: readonly TreeInstance[]): Canopy[] {
  const out: Canopy[] = [];
  for (const t of trees) {
    const s = t.scale;
    const y = t.y - 0.1;
    if (t.variant === 0) {
      out.push({ x: t.x, y: y + 4.4 * s, z: t.z, r: 2.3 * s });
      // Side blob at local (1.1, 3.6, 0.6), turned with the tree.
      const c = Math.cos(t.rotation);
      const sn = Math.sin(t.rotation);
      out.push({
        x: t.x + (1.1 * c + 0.6 * sn) * s,
        y: y + 3.6 * s,
        z: t.z + (-1.1 * sn + 0.6 * c) * s,
        r: 1.5 * s,
      });
    } else if (t.variant === 1) {
      out.push({ x: t.x, y: y + 3.3 * s, z: t.z, r: 1.8 * s });
    } else {
      out.push({ x: t.x, y: y + 4.4 * s, z: t.z, r: 1.6 * s });
      out.push({ x: t.x, y: y + 6.0 * s, z: t.z, r: 1.5 * s });
    }
  }
  return out;
}

/** What must stay walkable: walkway centrelines (flat x,z pairs) and single points (nodes, doors). */
export interface KeepClear {
  paths: readonly { kind: string; layer: number; pts: readonly number[] }[];
  points: readonly Vec2[];
}

/** Tests whether a footprint blocks a walkway centreline or a keep-clear point for a player of `radius`. */
export interface LineIndex {
  blocks(outline: readonly Vec2[]): boolean;
}

/**
 * Index of every line the router uses (all walkway centrelines, including plaza crossings and mapped
 * tunnels/bridges, which the player walks at ground level in this world) and every point that must stay
 * standable (navgraph nodes, entrances).
 */
export function makeLineIndex(keep: KeepClear, radius: number): LineIndex {
  const segs: number[] = [];
  for (const p of keep.paths) {
    for (let i = 0; i + 3 < p.pts.length; i += 2) {
      segs.push(p.pts[i]!, p.pts[i + 1]!, p.pts[i + 2]!, p.pts[i + 3]!);
    }
  }
  const nSegs = segs.length / 4;
  const grid = new SpatialGrid(nSegs + keep.points.length, 16);
  for (let i = 0; i < nSegs; i++) {
    const [ax, az, bx, bz] = [segs[i * 4]!, segs[i * 4 + 1]!, segs[i * 4 + 2]!, segs[i * 4 + 3]!];
    grid.insert(i, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz));
  }
  keep.points.forEach((p, k) => grid.insert(nSegs + k, p.x, p.z, p.x, p.z));
  const scratch: number[] = [];
  return {
    blocks(outline) {
      const ob = makeObstacle(outline);
      scratch.length = 0;
      const ids = grid.query(
        ob.minX - radius,
        ob.minZ - radius,
        ob.maxX + radius,
        ob.maxZ + radius,
        scratch,
      );
      const probes = [{ x: (ob.minX + ob.maxX) / 2, z: (ob.minZ + ob.maxZ) / 2 }, ...outline];
      for (const i of ids) {
        if (i >= nSegs) {
          if (pushOutOfObstacle(keep.points[i - nSegs]!, radius, ob)) return true;
          continue;
        }
        const a = { x: segs[i * 4]!, z: segs[i * 4 + 1]! };
        const b = { x: segs[i * 4 + 2]!, z: segs[i * 4 + 3]! };
        for (const p of probes) {
          if (pushOutOfObstacle(closestPointOnSegment(p, a, b), radius, ob)) return true;
        }
      }
      return false;
    },
  };
}

/**
 * Drop the colliders that would block a walkway centreline or a point that must stay reachable
 * (navgraph nodes, entrances) for a player of radius `radius`. Props and trees are moved off those
 * lines when they are placed (`clearOfLines`), so this is only a safety net for the few that found
 * no free spot nearby: a prop you can walk through is better than a path you can't use.
 */
export function dropBlocking(
  colliders: readonly SolidBuilding[],
  keep: KeepClear,
  radius: number,
): SolidBuilding[] {
  const lines = makeLineIndex(keep, radius);
  // Overhead colliders (shelter roofs) are never in the way.
  return colliders.filter((c) => c.bottom !== undefined || !lines.blocks(c.outline));
}
