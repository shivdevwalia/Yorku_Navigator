/**
 * Route planning: from an arbitrary position to the best entrance of a destination building,
 * with a simplified polyline, walking-time estimate and turn-by-turn steps.
 *
 * Pure logic. Landmark names come from a caller-supplied lookup function (see `makeLandmarkLookup`).
 */

import { astar, edgeCostTable, type AStarOptions, type Anchor, type PathPoint } from './astar';
import type { Building, XZ } from './data';
import type { EdgeSnap, NavGraph } from './navgraph';

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

/** Anything with a name, a centroid and entrances (a `Building` fits). */
export interface RouteDestination {
  id?: string;
  name: string;
  centroid: XZ;
  entrances: readonly { x: number; z: number; type?: string; node?: number }[];
}

/**
 * The doors a route may end at: those joined to the walking network (`node` set), or all of them
 * when the data has no node ids. Doors without a node are inside a neighbouring building's walls
 * (connecting doors) or emergency exits.
 */
export function routableEntrances<E extends { node?: number }>(entrances: readonly E[]): E[] {
  const joined = entrances.filter((e) => e.node !== undefined);
  return joined.length > 0 ? joined : [...entrances];
}

export interface RouteStart {
  x: number;
  z: number;
  y?: number;
}

/**
 * Returns a human-friendly name for something near (x, z), or null/undefined if nothing is close.
 * `avoid` lists names that must not be returned (the lookup should fall back to the next best one);
 * callers also drop an avoided name from a lookup that ignores the argument.
 */
export type LandmarkLookup = (
  x: number,
  z: number,
  avoid?: ReadonlySet<string>,
) => string | null | undefined;

export interface TurnThresholds {
  /** Heading changes below this many degrees count as "straight" (no instruction). Default 25. */
  slight: number;
  /** At or above: a normal turn. Default 60. */
  turn: number;
  /** At or above: a sharp turn. Default 120. */
  sharp: number;
}

export const DEFAULT_TURN_THRESHOLDS: Readonly<TurnThresholds> = {
  slight: 25,
  turn: 60,
  sharp: 120,
};

export interface PlanRouteOptions extends AStarOptions {
  /** Walking speed in m/s (default 1.35). */
  walkSpeed?: number;
  /** Extra time factor on steps (default 1.2 = +20%). */
  stepsTimeFactor?: number;
  landmark?: LandmarkLookup;
  /** Max distance (m) from the start / an entrance to the walking network (default 150). */
  maxSnapDistance?: number;
  /** Collinear-merge tolerance in metres (default 0.5). */
  simplifyTolerance?: number;
  turnThresholds?: Partial<TurnThresholds>;
  /** Consecutive same-direction vertices within this many metres form one turn (default 15). */
  turnClusterMeters?: number;
  /** Turns closer than this (m) to the start or the arrival are not announced (default 4). */
  minTurnDistance?: number;
  /** Ignore small disconnected pieces of the network when snapping (default true). */
  restrictToLargestComponent?: boolean;
  /**
   * True when a straight walk between two points is clear of walls. Used to pick where the start
   * joins the network: the nearest path behind a wall is skipped for one the player can walk to.
   */
  clearLeg?: (ax: number, az: number, bx: number, bz: number) => boolean;
  /** The start may also join paths up to this much (m) farther than the nearest (default 6). */
  startAlternatives?: number;
}

/**
 * A door joined to the network (`node` set) snaps to the network within this many metres unless
 * `clearLeg` can vouch for a longer straight leg. Its own connector is at 0 m; a far snap means the
 * connector is not usable on this trip (e.g. step-free and the door is reached by steps), and a long
 * straight leg to some other path could cross a building.
 */
export const DOOR_SNAP_DISTANCE = 6;

/** The start may join a path up to this much (m) farther than the nearest one (see planRoute). */
export const START_ALTERNATIVES_M = 6;

/** Default walking speed (m/s) and extra time factor on steps used by `planRoute`. */
export const DEFAULT_WALK_SPEED = 1.35;
export const DEFAULT_STEPS_FACTOR = 1.2;

/**
 * Travel time (s) for a route at `speed` m/s on the flat parts. Steps are always taken on foot
 * (you dismount), at `walkSpeed` with the steps time factor.
 */
export function durationForSpeed(
  route: { length: number; stepsLength: number },
  speed: number,
  walkSpeed = DEFAULT_WALK_SPEED,
  stepsFactor = DEFAULT_STEPS_FACTOR,
): number {
  const flat = Math.max(0, route.length - route.stepsLength);
  return flat / speed + (route.stepsLength / walkSpeed) * stepsFactor;
}

export type TurnClass = 'straight' | 'slight' | 'turn' | 'sharp';

export type StepKind =
  | 'depart'
  | 'slight-left'
  | 'slight-right'
  | 'left'
  | 'right'
  | 'sharp-left'
  | 'sharp-right'
  | 'steps'
  | 'crossing'
  | 'arrive';

export interface RouteStep {
  kind: StepKind;
  /** Ready-to-show text, e.g. "Turn left near Vari Hall". */
  text: string;
  /** Metres walked from the previous step to this one (0 for `depart`). */
  distance: number;
  /** Metres from the route start to this step. */
  distanceFromStart: number;
  point: PathPoint;
  landmark?: string;
  /** Compass bearing (degrees clockwise from north) of travel after this step. Absent on `arrive`. */
  bearing?: number;
}

export interface RouteEntrance {
  index: number;
  x: number;
  z: number;
  type?: string;
  /** True when the destination had no entrances and its centroid was used. */
  fallback: boolean;
}

export interface RoutePlan {
  ok: true;
  /** Simplified polyline from the start position to the entrance. */
  polyline: PathPoint[];
  /** Kind of each polyline segment (`polyline.length - 1` entries); `access` = off-network leg. */
  segmentKinds: string[];
  /** Total walking length in metres. */
  length: number;
  /** Metres of the route that are on steps. */
  stepsLength: number;
  /** Walking time in seconds. */
  duration: number;
  /** True when the route uses no steps. */
  stepFree: boolean;
  entrance: RouteEntrance;
  steps: RouteStep[];
}

export type RouteFailureReason =
  'start-not-near-network' | 'destination-not-near-network' | 'no-path';

export interface RouteFailure {
  ok: false;
  reason: RouteFailureReason;
  message: string;
}

export type RouteResult = RoutePlan | RouteFailure;

// ---------------------------------------------------------------------------------------------
// Geometry helpers (exported for tests / reuse)
// ---------------------------------------------------------------------------------------------

/** Compass bearing in degrees [0, 360), 0 = north (-z), 90 = east (+x). */
export function bearingOf(dx: number, dz: number): number {
  const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return (deg + 360) % 360;
}

const CARDINALS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
];

export function cardinalOf(bearing: number): string {
  return CARDINALS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]!;
}

/** Signed heading change in degrees, in (-180, 180]; positive = right turn (clockwise on the map). */
export function turnAngle(bearingBefore: number, bearingAfter: number): number {
  let d = bearingAfter - bearingBefore;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

export function classifyTurn(
  angleDeg: number,
  thresholds: Partial<TurnThresholds> = {},
): TurnClass {
  const t = { ...DEFAULT_TURN_THRESHOLDS, ...thresholds };
  const a = Math.abs(angleDeg);
  if (a < t.slight) return 'straight';
  if (a < t.turn) return 'slight';
  if (a < t.sharp) return 'turn';
  return 'sharp';
}

type P2 = readonly [number, number, number?];

function dist(a: P2, b: P2): number {
  return Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
}

function pointSegDistance(p: P2, a: P2, b: P2): number {
  const dx = b[0]! - a[0]!;
  const dz = b[1]! - a[1]!;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((p[0]! - a[0]!) * dx + (p[1]! - a[1]!) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0]! - (a[0]! + t * dx), p[1]! - (a[1]! + t * dz));
}

/** Douglas–Peucker on one run of points; returns the indices (into `pts`) to keep. */
function douglasPeucker(pts: readonly PathPoint[], tolerance: number): number[] {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [lo, hi] = stack.pop()!;
    let worst = -1;
    let worstD = tolerance;
    for (let i = lo + 1; i < hi; i++) {
      const d = pointSegDistance(pts[i]!, pts[lo]!, pts[hi]!);
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([lo, worst], [worst, hi]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

/**
 * Merges (nearly) collinear points. Every point where the segment kind changes is preserved so that
 * "steps" / "crossing" stretches stay exact. `kinds[i]` is the kind of segment `points[i] -> points[i+1]`.
 */
export function simplifyPolyline(
  points: readonly PathPoint[],
  kinds: readonly string[],
  tolerance = 0.5,
): { points: PathPoint[]; kinds: string[] } {
  if (points.length <= 2) return { points: [...points], kinds: [...kinds] };
  const outPts: PathPoint[] = [points[0]!];
  const outKinds: string[] = [];
  let runStart = 0;
  for (let i = 1; i <= kinds.length; i++) {
    if (i === kinds.length || kinds[i] !== kinds[runStart]) {
      // run covers points[runStart .. i], all segments of kind kinds[runStart]
      const run = points.slice(runStart, i + 1);
      const keep = douglasPeucker(run, tolerance);
      for (let k = 1; k < keep.length; k++) {
        outPts.push(run[keep[k]!]!);
        outKinds.push(kinds[runStart]!);
      }
      runStart = i;
    }
  }
  return { points: outPts, kinds: outKinds };
}

// ---------------------------------------------------------------------------------------------
// Landmarks
// ---------------------------------------------------------------------------------------------

function distanceToOutline(
  x: number,
  z: number,
  outline: readonly (readonly [number, number])[],
): number {
  const n = outline.length;
  if (n === 0) return Infinity;
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = outline[i]!;
    const b = outline[j]!;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside;
    best = Math.min(best, pointSegDistance([x, z], a, b));
  }
  return inside ? 0 : best;
}

export interface LandmarkOptions {
  /** Ignore buildings farther than this from the point (default 60 m). */
  maxDistance?: number;
  /** Building ids that must never be used as landmarks. */
  exclude?: readonly string[];
  /** Footprints smaller than this (m²) are never landmarks (default 40). */
  minArea?: number;
}

/** OSM-style ids (`w839671214`, `r123.1`), which the data loader uses as the name of unnamed buildings. */
const OSM_ID_NAME = /^[wrn]\d+(?:\.\d+)?$/i;

/** Building types that make poor landmarks (sheds, shelters, ...). */
const MINOR_TYPES = new Set([
  'shelter',
  'roof',
  'garage',
  'garages',
  'carport',
  'shed',
  'hut',
  'cabin',
  'kiosk',
  'storage_tank',
  'service',
  'transformer_tower',
  'toilets',
]);

/** True if `b` has a real, human-readable name (not an id or empty fallback). */
export function hasLandmarkName(b: Pick<Building, 'id' | 'name'>): boolean {
  const name = b.name?.trim();
  return !!name && name !== b.id && !OSM_ID_NAME.test(name);
}

function ringArea(outline: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    a += outline[j]![0] * outline[i]![1] - outline[i]![0] * outline[j]![1];
  }
  return Math.abs(a) / 2;
}

/**
 * Builds a `LandmarkLookup` returning the name of a nearby named building. Unnamed buildings (whose
 * "name" is just an OSM id), tiny footprints and sheds/shelters are never used. Larger buildings are
 * preferred: the score is the footprint distance plus a penalty of up to 20 m for small footprints.
 * Returns undefined when nothing suitable is within `maxDistance`.
 */
export function makeLandmarkLookup(
  buildings: readonly Building[],
  options: LandmarkOptions = {},
): LandmarkLookup {
  const maxDistance = options.maxDistance ?? 60;
  const minArea = options.minArea ?? 40;
  const excluded = new Set(options.exclude ?? []);
  const candidates = buildings
    .filter((b) => hasLandmarkName(b) && !excluded.has(b.id) && !MINOR_TYPES.has(b.buildingType))
    .map((b) => ({ b, area: b.outline.length >= 3 ? ringArea(b.outline) : 0 }))
    .filter((c) => c.b.outline.length < 3 || c.area >= minArea);
  return (x, z, avoid) => {
    let best: string | undefined;
    let bestScore = Infinity;
    for (const { b, area } of candidates) {
      if (avoid?.has(b.name)) continue;
      const d =
        b.outline.length >= 3
          ? distanceToOutline(x, z, b.outline)
          : Math.hypot(b.centroid.x - x, b.centroid.z - z);
      if (d > maxDistance) continue;
      const score = d + 20 * (1 - Math.min(1, Math.sqrt(area) / 80));
      if (score < bestScore) {
        bestScore = score;
        best = b.name;
      }
    }
    return best;
  };
}

// ---------------------------------------------------------------------------------------------
// Turn-by-turn
// ---------------------------------------------------------------------------------------------

interface Maneuver {
  vertex: number;
  kind: StepKind;
}

function turnKind(angle: number, cls: TurnClass): StepKind {
  const side = angle < 0 ? 'left' : 'right';
  if (cls === 'slight') return `slight-${side}`;
  if (cls === 'sharp') return `sharp-${side}`;
  return side;
}

function stepText(kind: StepKind, landmark: string | undefined, destName: string): string {
  const near = landmark ? ` near ${landmark}` : '';
  switch (kind) {
    case 'slight-left':
      return `Bear left${near}`;
    case 'slight-right':
      return `Bear right${near}`;
    case 'left':
      return `Turn left${near}`;
    case 'right':
      return `Turn right${near}`;
    case 'sharp-left':
      return `Make a sharp left${near}`;
    case 'sharp-right':
      return `Make a sharp right${near}`;
    case 'steps':
      return `Take the steps${near}`;
    case 'crossing':
      return `Cross the road${near}`;
    case 'arrive':
      return `Arrive at ${destName}`;
    case 'depart':
      return 'Head out';
  }
}

/** The departure direction word looks this many metres ahead along the route. */
export const DEPART_LOOKAHEAD = 20;

/**
 * Turn-by-turn steps for a (simplified) polyline. Straight stretches produce no step; consecutive
 * same-direction vertices within `turnClusterMeters` are merged into a single turn.
 */
export function buildSteps(
  points: readonly PathPoint[],
  kinds: readonly string[],
  destinationName: string,
  options: Pick<
    PlanRouteOptions,
    'landmark' | 'turnThresholds' | 'turnClusterMeters' | 'minTurnDistance'
  > = {},
): RouteStep[] {
  const n = points.length;
  // Never name the destination, the origin landmark, or repeat the previous step's landmark.
  const baseAvoid = new Set<string>(destinationName ? [destinationName] : []);
  const landmarkOf = (p: PathPoint, extraAvoid?: string): string | undefined => {
    const avoid = new Set(baseAvoid);
    if (extraAvoid) avoid.add(extraAvoid);
    const lm = options.landmark?.(p[0], p[1], avoid) ?? undefined;
    return lm && !avoid.has(lm) ? lm : undefined;
  };
  if (n < 2) {
    const p = points[0] ?? [0, 0];
    return [
      {
        kind: 'arrive',
        text: stepText('arrive', undefined, destinationName),
        distance: 0,
        distanceFromStart: 0,
        point: p,
      },
    ];
  }
  const cluster = options.turnClusterMeters ?? 15;
  const minTurn = options.minTurnDistance ?? 4;

  // cumulative distance and per-segment bearing
  const s = new Float64Array(n);
  const bearing = new Float64Array(n - 1);
  for (let i = 1; i < n; i++) {
    s[i] = s[i - 1]! + dist(points[i - 1]!, points[i]!);
    bearing[i - 1] = bearingOf(
      points[i]![0] - points[i - 1]![0],
      points[i]![1] - points[i - 1]![1],
    );
  }

  const maneuvers: Maneuver[] = [];

  // Turns: signed angle at each interior vertex, clustered by same-sign runs.
  const NOISE = 2;
  const angle = new Float64Array(n);
  for (let i = 1; i <= n - 2; i++) angle[i] = turnAngle(bearing[i - 1]!, bearing[i]!);
  let i = 1;
  while (i <= n - 2) {
    if (Math.abs(angle[i]!) < NOISE) {
      i++;
      continue;
    }
    const sign = Math.sign(angle[i]!);
    let sum = angle[i]!;
    let best = i;
    let j = i + 1;
    while (j <= n - 2 && s[j]! - s[i]! <= cluster) {
      const a = angle[j]!;
      if (Math.abs(a) >= NOISE) {
        if (Math.sign(a) !== sign) break;
        sum += a;
        if (Math.abs(a) > Math.abs(angle[best]!)) best = j;
      }
      j++;
    }
    const cls = classifyTurn(sum, options.turnThresholds);
    const far = s[best]! >= minTurn && s[n - 1]! - s[best]! >= minTurn;
    if (cls !== 'straight' && far) maneuvers.push({ vertex: best, kind: turnKind(sum, cls) });
    i = j;
  }

  // Steps / crossings: where the segment kind changes into one of them.
  for (let k = 1; k < kinds.length; k++) {
    if (kinds[k] !== kinds[k - 1] && (kinds[k] === 'steps' || kinds[k] === 'crossing')) {
      maneuvers.push({ vertex: k, kind: kinds[k] as 'steps' | 'crossing' });
    }
  }
  // Order by position; at the same vertex the turn comes before steps/crossing.
  const rank = (m: Maneuver): number => (m.kind === 'steps' || m.kind === 'crossing' ? 1 : 0);
  maneuvers.sort((a, b) => a.vertex - b.vertex || rank(a) - rank(b));

  const steps: RouteStep[] = [];
  // The general direction of the first stretch (DEPART_LOOKAHEAD m), not of the first segment,
  // which is often a short access leg to the path (NAV-06: "Head west" when the walk goes NNW).
  // Up to the first announced turn at most, so "Head west, then turn left" stays consistent.
  const firstTurn = maneuvers.length > 0 ? s[maneuvers[0]!.vertex]! : Infinity;
  const look = Math.min(DEPART_LOOKAHEAD, firstTurn, s[n - 1]!);
  let k = 1;
  while (k < n - 1 && s[k]! < look) k++;
  const segLen = s[k]! - s[k - 1]!;
  const f = segLen > 0 ? (look - s[k - 1]!) / segLen : 1;
  const ahead = [
    points[k - 1]![0] + (points[k]![0] - points[k - 1]![0]) * f,
    points[k - 1]![1] + (points[k]![1] - points[k - 1]![1]) * f,
  ] as const;
  const startBearing =
    Math.hypot(ahead[0] - points[0]![0], ahead[1] - points[0]![1]) > 1e-6
      ? bearingOf(ahead[0] - points[0]![0], ahead[1] - points[0]![1])
      : bearing[0]!;
  const startLandmark = landmarkOf(points[0]!);
  if (startLandmark) baseAvoid.add(startLandmark);
  let prevLandmark: string | undefined;
  steps.push({
    kind: 'depart',
    text: `Head ${cardinalOf(startBearing)}${startLandmark ? ` from ${startLandmark}` : ''}`,
    distance: 0,
    distanceFromStart: 0,
    point: points[0]!,
    ...(startLandmark ? { landmark: startLandmark } : {}),
    bearing: startBearing,
  });
  let prevS = 0;
  for (const m of maneuvers) {
    const p = points[m.vertex]!;
    // Don't repeat the previous step's landmark ("near Ross" on every turn).
    const lm = landmarkOf(p, prevLandmark);
    prevLandmark = lm;
    steps.push({
      kind: m.kind,
      text: stepText(m.kind, lm, destinationName),
      distance: s[m.vertex]! - prevS,
      distanceFromStart: s[m.vertex]!,
      point: p,
      ...(lm ? { landmark: lm } : {}),
      bearing: bearing[m.vertex]!,
    });
    prevS = s[m.vertex]!;
  }
  steps.push({
    kind: 'arrive',
    text: stepText('arrive', undefined, destinationName),
    distance: s[n - 1]! - prevS,
    distanceFromStart: s[n - 1]!,
    point: points[n - 1]!,
  });
  return steps;
}

// ---------------------------------------------------------------------------------------------
// planRoute
// ---------------------------------------------------------------------------------------------

interface EntranceCandidate {
  index: number;
  x: number;
  z: number;
  type?: string;
  fallback: boolean;
  snap: EdgeSnap;
}

interface RawSegment {
  len: number;
  kind: string;
}

interface Components {
  label: Int32Array;
  main: number;
}

const stepFreeCache = new WeakMap<NavGraph, Components>();

/**
 * Connected components over the edges the trip may use (finite cost). The default network is the
 * graph's own components; step-free components are computed once per graph and cached.
 */
function usableComponents(
  graph: NavGraph,
  costs: Float64Array,
  options: PlanRouteOptions,
): Components {
  if (!options.avoidSteps && !options.kindCost) {
    return { label: graph.component, main: graph.largestComponent };
  }
  const cacheable = !options.kindCost;
  const cached = cacheable ? stepFreeCache.get(graph) : undefined;
  if (cached) return cached;
  const n = graph.nodeCount;
  const label = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  let count = 0;
  let main = 0;
  let mainSize = -1;
  for (let s = 0; s < n; s++) {
    if (label[s] !== -1) continue;
    label[s] = count;
    stack.push(s);
    let size = 0;
    while (stack.length > 0) {
      const u = stack.pop()!;
      size++;
      for (let p = graph.adjStart[u]!; p < graph.adjStart[u + 1]!; p++) {
        const v = graph.adjNode[p]!;
        if (label[v] === -1 && costs[graph.adjEdge[p]!] !== Infinity) {
          label[v] = count;
          stack.push(v);
        }
      }
    }
    if (size > mainSize) {
      mainSize = size;
      main = count;
    }
    count++;
  }
  const result = { label, main };
  if (cacheable) stepFreeCache.set(graph, result);
  return result;
}

export function planRoute(
  graph: NavGraph,
  from: RouteStart,
  destination: RouteDestination,
  options: PlanRouteOptions = {},
): RouteResult {
  const maxSnap = options.maxSnapDistance ?? 150;
  const costs = edgeCostTable(graph, options);
  const mainOnly = options.restrictToLargestComponent ?? true;
  // Components of the part of the network this trip may use (step-free trips cannot cross steps), so a
  // door whose nearest path is a stub cut off by steps snaps to the connected network instead.
  const comps = usableComponents(graph, costs, options);
  const accept = (e: number): boolean =>
    costs[e] !== Infinity && (!mainOnly || comps.label[graph.edgeA[e]!] === comps.main);

  /**
   * Nearest usable point of the network within `maxD`. With `clearLeg`, a point behind a wall is
   * skipped for the nearest one that can be walked to in a straight line (up to `clearMax` metres;
   * when none is found, the plain nearest point within `maxD` is used).
   */
  const snapFrom = (x: number, z: number, maxD: number, clearMax = maxD): EdgeSnap | null => {
    const first = graph.nearestPointOnEdge(x, z, { maxDistance: Math.max(maxD, clearMax), accept });
    const clear = options.clearLeg;
    if (!first || !clear) return first && first.distance <= maxD ? first : null;
    if (first.distance <= clearMax && clear(x, z, first.x, first.z)) return first;
    const tried = new Set<number>([first.edge]);
    for (let k = 0; k < 12; k++) {
      const s = graph.nearestPointOnEdge(x, z, {
        maxDistance: clearMax,
        accept: (e) => !tried.has(e) && accept(e),
      });
      if (!s) break;
      if (clear(x, z, s.x, s.z)) return s;
      tried.add(s.edge);
    }
    return first.distance <= maxD ? first : null;
  };
  const startSnap = snapFrom(from.x, from.z, maxSnap);
  if (!startSnap) {
    return {
      ok: false,
      reason: 'start-not-near-network',
      message: 'Your position is not near a walkable path.',
    };
  }

  const doors = routableEntrances(destination.entrances);
  const fallback = doors.length === 0;
  const rawEntrances: { x: number; z: number; type?: string; node?: number }[] = fallback
    ? [{ x: destination.centroid.x, z: destination.centroid.z }]
    : doors;
  const candidates: EntranceCandidate[] = [];
  let doorsOffTrip = 0;
  rawEntrances.forEach((e, i) => {
    // Index into `destination.entrances` (the doors list may be filtered).
    const index = fallback ? i : destination.entrances.indexOf(e);
    // A joined door snaps near its own connector, or (with `clearLeg`) to any path it can be
    // walked to in a straight line.
    const joined = e.node !== undefined;
    const snap = joined
      ? snapFrom(e.x, e.z, DOOR_SNAP_DISTANCE, options.clearLeg ? maxSnap : DOOR_SNAP_DISTANCE)
      : snapFrom(e.x, e.z, maxSnap);
    if (!snap && joined) doorsOffTrip++;
    if (snap)
      candidates.push({
        index,
        x: e.x,
        z: e.z,
        ...(e.type ? { type: e.type } : {}),
        fallback,
        snap,
      });
  });
  if (candidates.length === 0 && doorsOffTrip > 0) {
    return { ok: false, reason: 'no-path', message: `No walkable route to ${destination.name}.` };
  }
  if (candidates.length === 0) {
    return {
      ok: false,
      reason: 'destination-not-near-network',
      message: `${destination.name} has no entrance near a walkable path.`,
    };
  }

  // The start may join any of the few paths within START_ALTERNATIVES_M of the nearest one (that
  // it can walk to), so it does not walk to the nearest path only to turn back along a parallel one.
  const startSnaps: EdgeSnap[] = [startSnap];
  {
    const tried = new Set<number>([startSnap.edge]);
    const limit = startSnap.distance + (options.startAlternatives ?? START_ALTERNATIVES_M);
    for (let k = 0; k < 8 && limit > startSnap.distance; k++) {
      const alt = graph.nearestPointOnEdge(from.x, from.z, {
        maxDistance: limit,
        accept: (e) => !tried.has(e) && accept(e),
      });
      if (!alt) break;
      tried.add(alt.edge);
      if (!options.clearLeg || options.clearLeg(from.x, from.z, alt.x, alt.z)) startSnaps.push(alt);
    }
  }
  // Anchors: a mid-edge point connects to both ends of its edge, priced by the partial edge.
  const starts: Anchor[] = [];
  const startOwner: number[] = []; // starts[i] belongs to startSnaps[startOwner[i]]
  startSnaps.forEach((ss, si) => {
    starts.push({ node: ss.a, cost: ss.distance + ss.t * costs[ss.edge]! });
    starts.push({ node: ss.b, cost: ss.distance + (1 - ss.t) * costs[ss.edge]! });
    startOwner.push(si, si);
  });
  const goals: Anchor[] = [];
  const goalOwner: number[] = []; // goals[i] belongs to candidates[goalOwner[i]]
  candidates.forEach((c, ci) => {
    const { snap } = c;
    goals.push({ node: snap.a, cost: snap.distance + snap.t * costs[snap.edge]! });
    goalOwner.push(ci);
    goals.push({ node: snap.b, cost: snap.distance + (1 - snap.t) * costs[snap.edge]! });
    goalOwner.push(ci);
  });

  const found = astar(graph, starts, goals, options, costs);

  // Start and entrance on the same edge: walking straight along it may beat any graph path.
  let direct: { cost: number; ci: number; si: number } | undefined;
  candidates.forEach((c, ci) => {
    startSnaps.forEach((ss, si) => {
      if (c.snap.edge !== ss.edge) return;
      const cost = ss.distance + c.snap.distance + Math.abs(ss.t - c.snap.t) * costs[ss.edge]!;
      if (!direct || cost < direct.cost) direct = { cost, ci, si };
    });
  });

  if (!found && !direct) {
    return { ok: false, reason: 'no-path', message: `No walkable route to ${destination.name}.` };
  }

  const pointOf = (x: number, z: number, y: number | undefined): PathPoint =>
    graph.ys ? [x, z, y ?? 0] : [x, z];
  const pts: PathPoint[] = [pointOf(from.x, from.z, from.y ?? startSnap.y)];
  const raw: RawSegment[] = [];
  const push = (p: PathPoint, kind: string, lengthOverride?: number): void => {
    const last = pts[pts.length - 1]!;
    const d = dist(last, p);
    if (d < 1e-6) return;
    pts.push(p);
    raw.push({ len: lengthOverride ?? d, kind });
  };
  const kindOf = (edge: number): string => graph.kindNames[graph.edgeKind[edge]!]!;
  const snapPoint = (s: EdgeSnap): PathPoint => pointOf(s.x, s.z, s.y);

  let chosen: EntranceCandidate;
  if (direct && (!found || direct.cost <= found.cost)) {
    chosen = candidates[direct.ci]!;
    const ss = startSnaps[direct.si]!;
    push(snapPoint(ss), 'access');
    push(
      snapPoint(chosen.snap),
      kindOf(ss.edge),
      Math.abs(ss.t - chosen.snap.t) * graph.edgeLength[ss.edge]!,
    );
  } else {
    const r = found!;
    chosen = candidates[goalOwner[r.goalIndex]!]!;
    const ss = startSnaps[startOwner[r.startIndex]!]!;
    push(snapPoint(ss), 'access');
    // start snap -> first node (partial edge)
    const firstNode = r.nodes[0]!;
    const startT = firstNode === ss.a ? ss.t : 1 - ss.t;
    push(
      pointOf(graph.xs[firstNode]!, graph.zs[firstNode]!, graph.ys?.[firstNode]),
      kindOf(ss.edge),
      startT * graph.edgeLength[ss.edge]!,
    );
    for (let i = 0; i < r.edges.length; i++) {
      const nd = r.nodes[i + 1]!;
      push(
        pointOf(graph.xs[nd]!, graph.zs[nd]!, graph.ys?.[nd]),
        kindOf(r.edges[i]!),
        graph.edgeLength[r.edges[i]!],
      );
    }
    const lastNode = r.nodes[r.nodes.length - 1]!;
    const endT = lastNode === chosen.snap.a ? chosen.snap.t : 1 - chosen.snap.t;
    push(
      snapPoint(chosen.snap),
      kindOf(chosen.snap.edge),
      endT * graph.edgeLength[chosen.snap.edge]!,
    );
  }
  push(pointOf(chosen.x, chosen.z, chosen.snap.y), 'access');

  // Totals from the unsimplified path.
  const speed = options.walkSpeed ?? DEFAULT_WALK_SPEED;
  const stepsFactor = options.stepsTimeFactor ?? DEFAULT_STEPS_FACTOR;
  let length = 0;
  let stepsLength = 0;
  let duration = 0;
  for (const seg of raw) {
    length += seg.len;
    const onSteps = seg.kind === 'steps';
    if (onSteps) stepsLength += seg.len;
    duration += (seg.len / speed) * (onSteps ? stepsFactor : 1);
  }

  const simplified = simplifyPolyline(
    pts,
    raw.map((s) => s.kind),
    options.simplifyTolerance ?? 0.5,
  );
  const steps = buildSteps(simplified.points, simplified.kinds, destination.name, options);

  return {
    ok: true,
    polyline: simplified.points,
    segmentKinds: simplified.kinds,
    length,
    stepsLength,
    duration,
    stepFree: stepsLength === 0,
    entrance: {
      index: chosen.index,
      x: chosen.x,
      z: chosen.z,
      ...(chosen.type ? { type: chosen.type } : {}),
      fallback: chosen.fallback,
    },
    steps,
  };
}
