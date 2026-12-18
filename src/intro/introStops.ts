import { approachPenalty, ensureRoofClearance, indexRoofs } from './introClearance';
import type { Roof } from './introClearance';
import { buildIntroPath } from './introPath';
import type { IntroPath, V3, Waypoint } from './introPath';

/** The landmarks the drone sweeps past, in order, with how it frames each one. */
export interface StopSpec {
  /** OSM building id (see `src/world/landmarks`). */
  id: string;
  /** Camera height above the roof (m). */
  alt: number;
  /** Sideways distance from the building, on the south side of the direction of travel (m). */
  standoff: number;
}

export const INTRO_STOPS: readonly StopSpec[] = [
  { id: 'r9095761', alt: 120, standoff: 190 }, // Sobeys Stadium / Aviva Centre
  { id: 'w239605501', alt: 85, standoff: 150 }, // Bergeron Centre
  { id: 'w29003851', alt: 60, standoff: 110 }, // Scott Library
  { id: 'w839466831', alt: 90, standoff: 110 }, // Ross Building
  { id: 'r11524916', alt: 80, standoff: 100 }, // Vari Hall (rotunda)
  { id: 'w144346950', alt: 75, standoff: 120 }, // York Lanes
  { id: 'w560848934', alt: 85, standoff: 140 }, // York University subway station
];

/** The slice of a building the path needs. */
export interface StopBuilding {
  id: string;
  centroid: { x: number; z: number };
  base: number;
  top: number;
}

/** Camera never dips closer than this to the terrain at a waypoint (m). */
export const MIN_FLIGHT_CLEARANCE = 22;

interface Opts {
  stops?: readonly StopSpec[];
  /** Ground height at (x, z). */
  ground: (x: number, z: number) => number;
  /** The follow-camera pose the flight must end on. */
  end: Waypoint;
  /** Building roofs; when given, the flight is lifted to clear them. */
  roofs?: readonly Roof[];
}

/** Opening shot: camera this far (m) from the campus centre, looking down at this pitch. */
export const OPENER_DISTANCE = 340;
export const OPENER_PITCH_DEG = 42;

function norm2(x: number, z: number): { x: number; z: number } {
  const l = Math.hypot(x, z);
  return l < 1e-6 ? { x: 1, z: 0 } : { x: x / l, z: z / l };
}

/**
 * Turns landmark positions into camera waypoints: a wide high opener, one framed pass per landmark
 * (camera on the south side of the travel direction so the sun is behind it), a swoop-down
 * waypoint and the follow pose. Stops whose building is missing are skipped.
 */
export function buildIntroWaypoints(buildings: readonly StopBuilding[], opts: Opts): Waypoint[] {
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const found = (opts.stops ?? INTRO_STOPS)
    .map((spec) => ({ spec, b: byId.get(spec.id) }))
    .filter((s): s is { spec: StopSpec; b: StopBuilding } => s.b !== undefined);

  const wps: Waypoint[] = [];
  const clampY = (x: number, z: number, y: number): number =>
    Math.max(y, opts.ground(x, z) + MIN_FLIGHT_CLEARANCE);

  found.forEach(({ spec, b }, i) => {
    const prev = found[i - 1]?.b ?? b;
    const next = found[i + 1]?.b ?? b;
    const d = norm2(next.centroid.x - prev.centroid.x, next.centroid.z - prev.centroid.z);
    // Right of the direction of travel (travelling east → south), i.e. the sunny side.
    const side = { x: -d.z, z: d.x };
    const px = b.centroid.x + side.x * spec.standoff;
    const pz = b.centroid.z + side.z * spec.standoff;
    wps.push({
      pos: { x: px, y: clampY(px, pz, b.top + spec.alt), z: pz },
      look: { x: b.centroid.x, y: b.base + (b.top - b.base) * 0.8, z: b.centroid.z },
    });
  });

  // Wide high opener, behind the first stop and looking across the campus.
  const first = wps[0];
  if (first && found.length > 1) {
    const centre: V3 = { x: 0, y: 0, z: 0 };
    for (const { b } of found) {
      centre.x += b.centroid.x / found.length;
      centre.z += b.centroid.z / found.length;
    }
    const d = norm2(centre.x - first.look.x, centre.z - first.look.z);
    // Steep enough that the horizon is out of frame: the campus fills the shot, not fog and sky.
    const ox = centre.x - d.x * OPENER_DISTANCE;
    const oz = centre.z - d.z * OPENER_DISTANCE;
    const cg = opts.ground(centre.x, centre.z);
    const oy = cg + OPENER_DISTANCE * Math.tan((OPENER_PITCH_DEG * Math.PI) / 180);
    wps.unshift({
      pos: { x: ox, y: clampY(ox, oz, oy), z: oz },
      look: { x: centre.x, y: cg, z: centre.z },
    });
  }

  // Swoop-down waypoint: back along the follow camera's line, 3.2× as far and 14 m higher. If that
  // approach skims a roof (the Vari Hall rotunda right beside the default spawn, UI-07), the swoop swings
  // round the player (and/or climbs) to the nearest direction with a clear approach.
  if (wps.length > 0) wps.push(chooseSwoop(wps, opts.end, opts.roofs));
  wps.push(opts.end);
  return opts.roofs ? ensureRoofClearance(wps, opts.roofs) : wps;
}

/** Swoop directions tried, in order of preference (degrees round the player from the follow line). */
const SWOOP_ANGLES = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
const SWOOP_LIFTS = [14, 30];

function chooseSwoop(
  before: readonly Waypoint[],
  end: Waypoint,
  roofs?: readonly Roof[],
): Waypoint {
  const { pos: ep, look: el } = end;
  const swoop = (deg: number, lift: number): Waypoint => {
    const a = (deg * Math.PI) / 180;
    const dx = (ep.x - el.x) * 3.2;
    const dz = (ep.z - el.z) * 3.2;
    return {
      pos: {
        x: el.x + dx * Math.cos(a) - dz * Math.sin(a),
        y: el.y + (ep.y - el.y) * 3.2 + lift,
        z: el.z + dx * Math.sin(a) + dz * Math.cos(a),
      },
      look: el,
    };
  };
  if (!roofs || roofs.length === 0) return swoop(0, SWOOP_LIFTS[0]!);
  const idx = indexRoofs(roofs);
  const prev = before[before.length - 1];
  let best = { w: swoop(0, SWOOP_LIFTS[0]!), pen: Infinity };
  for (const lift of SWOOP_LIFTS) {
    for (const deg of SWOOP_ANGLES) {
      const w = swoop(deg, lift);
      const pen = approachPenalty(prev ? [prev, w, end] : [w, end], idx);
      if (pen <= 0) return w;
      if (pen < best.pen) best = { w, pen };
    }
  }
  return best.w;
}

export function buildIntroPathFromBuildings(
  buildings: readonly StopBuilding[],
  opts: Opts,
): IntroPath {
  return buildIntroPath(buildIntroWaypoints(buildings, opts));
}
