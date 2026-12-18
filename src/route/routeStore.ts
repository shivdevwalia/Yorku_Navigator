/**
 * Navigation state. The minimap and the UI read this store.
 *
 *  - `destination`, `route`, `status`: see the project docs; `route` is the route as planned
 *    (it is not trimmed while walking, `progress.remainingPolyline` is).
 *  - `progress`: live numbers while a route exists (updated about 4 times a second).
 */
import { create } from 'zustand';
import { useModeStore } from '../modes/modeStore';
import type { GroundMode } from '../modes/modeTransitions';
import { usePlayerStore } from '../player/playerStore';
import { highlightBuilding, useWorldStore } from '../world/worldStore';
import type { WorldBuilding } from '../world/worldData';
import { parseRoom } from '../core/room';
import { resolveBuildingCode } from './classResolve';
import {
  blankLinkParams,
  buildDeepLinkSearch,
  findBuildingByQuery,
  notFoundMessage,
  parseDeepLink,
  removeLinkParams,
} from './deeplink';
import type { LinkParam } from './deeplink';
import {
  buildNavContextFromWorld,
  failureMessage,
  isFreeFor,
  planToBuilding,
  toStoreRoute,
} from './navContext';
import { arrivalStandPoint, routeHeading, startStandPoint } from './standPoint';
import type { FreeFn, StandPoint } from './standPoint';
import type { NavContext, StoreRoute } from './navContext';
import { cameraYawBehind, routeRuntime, teleport, flight } from './runtime';
import { isHere } from './tracking';
import { loadStations } from './startPoint';
import type { StartPlace } from './startPoint';

export interface RouteDestination {
  id: string;
  name: string;
  code: string | null;
  centroid: { x: number; z: number };
  /** Room inside the building ("110"), set when routing to a class. */
  room?: string;
}

export type RouteStatus = 'idle' | 'routing' | 'navigating' | 'arrived' | 'no-route';

export interface RouteProgress {
  /** Metres walked along the route. */
  along: number;
  remainingLength: number;
  /** Seconds, scaled from the planned duration. */
  remainingDuration: number;
  /** The part of the route still ahead, starting at the player's closest point on it. */
  remainingPolyline: [number, number][];
  /** Index into `route.steps` of the next instruction, or -1. */
  nextStepIndex: number;
  distanceToNextStep: number;
  /** Distance from the route (m). */
  lateral: number;
}

interface RouteState {
  destination: RouteDestination | null;
  route: StoreRoute | null;
  status: RouteStatus;
  /** Avoid steps (the "Step-free route" toggle; the user's choice, kept while biking). */
  stepFree: boolean;
  /**
   * Whether `route` (or the failed plan, for `no-route`) was planned avoiding steps. Bikes always
   * plan step-free (see `avoidsSteps`), so this can be true while `stepFree` is false.
   */
  plannedStepFree: boolean;
  /** Friendly explanation when `status` is `no-route`. */
  message: string | null;
  /** The user pressed Go (the card collapses into the live HUD). */
  started: boolean;
  /** Live progress; null while idle. */
  progress: RouteProgress | null;
  /** The fly-over is running. */
  flying: boolean;
  /** True when the destination had no entrance and its centre is used. */
  approximateEntrance: boolean;
  /**
   * The player was already at the destination's door when it was chosen ("You're here"): the card
   * stays up instead of an instant arrival; Go (or walking away and back) arrives.
   */
  here: boolean;
  /** Where the route starts when it is not the player (a station or a building); null = my position. */
  startPlace: StartPlace | null;
  /** Subway stations for the "Start from" menu (loaded once from pois.json). */
  stations: StartPlace[];

  setDestination: (id: string | null, room?: string) => void;
  setStepFree: (stepFree: boolean) => void;
  /** Plan from a place instead of the player (`null` = my position). */
  setStartPlace: (place: StartPlace | null) => void;
  setStations: (stations: StartPlace[]) => void;
  start: () => void;
  cancel: () => void;
  /** Plan again from the player's current position (same destination). */
  reroute: () => void;
  /** The ground mode changed (walk ↔ bike): plan again if the step rule changed. */
  onGroundModeChange: () => void;
  teleportToDestination: () => void;
  startFlight: () => void;
  stopFlight: () => void;
  setProgress: (p: RouteProgress | null) => void;
  arrive: () => void;
  finishArrival: () => void;
}

/**
 * Plan step-free? The user's toggle, or always on a bike: bikes can't ride stairs. Fly keeps the
 * ground mode it took off from (`ground`), so taking off or landing never changes the route.
 */
export function avoidsSteps(stepFree: boolean, ground: GroundMode): boolean {
  return stepFree || ground === 'bike';
}

/** Step-free planning for the current toggle and mode. */
function currentAvoidSteps(stepFree: boolean): boolean {
  return avoidsSteps(stepFree, useModeStore.getState().ground);
}

/** True if a route uses stairs (an instruction of kind `steps`). */
export function routeHasSteps(route: StoreRoute): boolean {
  return route.steps.some((s) => s.kind === 'steps');
}

let ctx: NavContext | null | undefined;
let ctxFor: unknown;

/** The routing context, built once from the loaded world data (null until the world is ready). */
export function getNavContext(): NavContext | null {
  const data = useWorldStore.getState().data;
  if (!data) return null;
  if (ctxFor !== data) {
    ctxFor = data;
    ctx = buildNavContextFromWorld(data);
  }
  return ctx ?? null;
}

/** Where routes start: the player, or the spawn point before the first frame has been drawn. */
export function playerStart(): { x: number; z: number } {
  const w = useWorldStore.getState();
  if (!w.rendered) return { x: w.spawn.x, z: w.spawn.z };
  const p = usePlayerStore.getState().position;
  return { x: p.x, z: p.z };
}

/**
 * Where the player can stand: outside every wall with room around them (the routing footprints,
 * plus the live world's colliders such as lamp posts and shelter walls when it is loaded).
 */
export function freeSpot(): FreeFn {
  const solidsFree = getNavContext() ? isFreeFor(getNavContext()!.solids) : () => true;
  const world = useWorldStore.getState().world;
  return (x, z) => {
    if (!solidsFree(x, z)) return false;
    if (!world) return true;
    if (world.buildingAt(x, z) !== null) return false;
    const p = { x, z };
    const out = world.resolveCollision(p, p, 0.5);
    return Math.hypot(out.x - x, out.z - z) < 0.05;
  };
}

/**
 * Moves the player to `p` facing `p.heading`, with the follow camera behind them. Movement is
 * camera-relative, so without turning the camera "forward" would still point at the old view (a
 * wall, after "Go" from a building: GAME-11). The yaw travels with the request and the follow
 * camera applies it when it snaps to the new spot, so the drone (fly mode) and the overview camera
 * are never turned (they used to swing by the same angle when the turn went through the look input).
 */
export function teleportFacing(p: StandPoint): void {
  teleport.request = { x: p.x, z: p.z, heading: p.heading, cameraYaw: cameraYawBehind(p.heading) };
}

/** True once we have written `?from=` ourselves, so that clearing it is ours to do. */
let wroteFrom = false;

function syncUrl(
  destination: RouteDestination | null,
  stepFree: boolean,
  startPlace: StartPlace | null,
): void {
  try {
    // `?from=` is only touched for a chosen start place (and cleaned up again), never for a spawn
    // point the page was opened with.
    const from = startPlace ? startPlace.ref : wroteFrom ? null : undefined;
    wroteFrom = startPlace !== null;
    const next =
      window.location.pathname +
      buildDeepLinkSearch(window.location.search, destination, stepFree, from) +
      window.location.hash;
    window.history.replaceState(null, '', next);
  } catch {
    // history unavailable (sandboxed iframe): the URL is a convenience only.
  }
}

function toDestination(b: WorldBuilding): RouteDestination {
  return { id: b.id, name: b.name, code: b.code, centroid: { x: b.centroid.x, z: b.centroid.z } };
}

interface Planned {
  route: StoreRoute | null;
  status: RouteStatus;
  message: string | null;
  approximateEntrance: boolean;
}

function plan(
  b: WorldBuilding,
  stepFree: boolean,
  place: StartPlace | null,
  biking = false,
): Planned {
  const c = getNavContext();
  if (!c) {
    return {
      route: null,
      status: 'no-route',
      message: 'The map is still loading.',
      approximateEntrance: false,
    };
  }
  // From the player, or from the entrance of a start place that gives the quickest walk.
  const starts = place ? place.points : [playerStart()];
  let result = planToBuilding(c, starts[0]!, b, { stepFree });
  for (const from of starts.slice(1)) {
    const r = planToBuilding(c, from, b, { stepFree });
    if (r.ok && (!result.ok || r.duration < result.duration)) result = r;
  }
  if (!result.ok) {
    let message = failureMessage(result.reason, b.name);
    if (stepFree && result.reason === 'no-path') {
      message = biking
        ? `No step-free route to ${b.name} for the bike. Get off the bike (B) to walk there.`
        : `No step-free route to ${b.name}. Try turning off "Step-free route".`;
    }
    return { route: null, status: 'no-route', message, approximateEntrance: false };
  }
  return {
    route: toStoreRoute(result),
    status: 'navigating',
    message: null,
    approximateEntrance: result.entrance.fallback,
  };
}

/** Everything about a route except where it starts (`startPlace` is kept while choosing a destination). */
const idle = {
  destination: null,
  route: null,
  status: 'idle' as RouteStatus,
  message: null,
  started: false,
  progress: null,
  flying: false,
  approximateEntrance: false,
  here: false,
};

export const useRouteStore = create<RouteState>((set, get) => ({
  ...idle,
  stepFree: false,
  plannedStepFree: false,
  startPlace: null,
  stations: [],

  setDestination(id, room) {
    flight.active = false;
    if (id === null) {
      set({ ...idle, startPlace: null });
      highlightBuilding(null);
      syncUrl(null, false, null);
      routeRuntime.routeVersion++;
      return;
    }
    const b = getNavContext()?.byId.get(id);
    if (!b) return;
    const { stepFree } = get();
    // Starting from the destination itself makes no sense: back to "My position".
    const current = get().startPlace;
    const startPlace = current?.id === b.id ? null : current;
    const dest = room ? { ...toDestination(b), room } : toDestination(b);
    set({ ...idle, destination: dest, status: 'routing', startPlace });
    highlightBuilding(b.id);
    const avoid = currentAvoidSteps(stepFree);
    const planned = plan(b, avoid, startPlace, avoid && !stepFree);
    routeRuntime.routeVersion++;
    routeRuntime.along = 0;
    const end = planned.route?.polyline.at(-1);
    const here =
      !startPlace &&
      !!end &&
      isHere(playerStart(), { x: end[0], z: end[1] }, planned.route?.length ?? Infinity);
    set({ ...planned, plannedStepFree: avoid, progress: null, here });
    syncUrl(dest, stepFree, startPlace);
  },

  setStartPlace(place) {
    set({ startPlace: place });
    const d = get().destination;
    if (d) get().setDestination(d.id, d.room);
  },

  setStations: (stations) => set({ stations }),

  setStepFree(stepFree) {
    set({ stepFree });
    const d = get().destination;
    if (d) {
      get().setDestination(d.id, d.room);
    }
  },

  start() {
    const { route, startPlace, destination, stepFree } = get();
    if (!route) return;
    if (startPlace && route.polyline.length >= 2) {
      // The walk begins at the start place: move the player there first, then it is "my position".
      // The route starts on the door (in the wall): stand a little way along it, facing the way to go.
      teleportFacing(startStandPoint(route.polyline, freeSpot()));
      set({ started: true, startPlace: null });
      if (destination) {
        syncUrl({ ...destination }, stepFree, null);
      }
      return;
    }
    set({ started: true });
    if (get().here) get().arrive(); // Go while standing at the door
  },

  cancel: () => get().setDestination(null),

  reroute() {
    const { destination, stepFree } = get();
    if (!destination) return;
    const b = getNavContext()?.byId.get(destination.id);
    if (!b) return;
    const avoid = currentAvoidSteps(stepFree);
    const planned = plan(b, avoid, get().startPlace, avoid && !stepFree);
    routeRuntime.routeVersion++;
    routeRuntime.along = 0;
    set({ ...planned, plannedStepFree: avoid, progress: null });
  },

  onGroundModeChange() {
    const { destination, route, status, stepFree, plannedStepFree, started, flying } = get();
    if (!destination || status === 'arrived' || status === 'idle') return;
    if (!needsReplan(currentAvoidSteps(stepFree), plannedStepFree, route, status)) return;
    // Previewing: plan again like choosing it (keeps the start place and "You're here").
    // Under way or during a fly-over: plan again in place (the card stays collapsed, the
    // fly-over keeps going).
    if (started || flying) get().reroute();
    else get().setDestination(destination.id, destination.room);
  },

  teleportToDestination() {
    const { route, destination } = get();
    if (!destination) return;
    let x = destination.centroid.x;
    let z = destination.centroid.z;
    let heading = Math.PI;
    if (route && route.polyline.length >= 2) {
      // Stand a few metres before the entrance, on the path and out of the walls, facing the door.
      ({ x, z, heading } = arrivalStandPoint(route.polyline, freeSpot()));
    } else {
      const b = getNavContext()?.byId.get(destination.id);
      const e = b?.entrances[0];
      if (e) {
        x = e.x;
        z = e.z;
      }
    }
    flight.active = false;
    set({ flying: false });
    teleportFacing({ x, z, heading });
  },

  startFlight() {
    if (!get().route) return;
    set({ flying: true });
  },
  stopFlight: () => set({ flying: false }),

  setProgress: (progress) => set({ progress }),

  arrive() {
    if (get().status !== 'navigating') return;
    flight.active = false;
    set({ status: 'arrived', flying: false });
  },

  finishArrival() {
    if (get().status !== 'arrived') return;
    set({ ...idle, startPlace: null });
    highlightBuilding(null);
    syncUrl(null, false, null);
    routeRuntime.routeVersion++;
  },
}));

/**
 * Does a route planned with `plannedStepFree` have to be planned again now that step-free is
 * `wantStepFree`? A route without stairs is already right for a bike, so mounting keeps it (no
 * reroute); a step-free plan is replanned when stairs are allowed again, as they may be shorter.
 */
export function needsReplan(
  wantStepFree: boolean,
  plannedStepFree: boolean,
  route: StoreRoute | null,
  status: RouteStatus,
): boolean {
  if (wantStepFree === plannedStepFree) return false;
  if (status === 'no-route' || !route) return true;
  return wantStepFree ? routeHasSteps(route) : true;
}

// Walk ↔ bike (directly, or by landing from fly on the other one): re-plan for the new step rule.
useModeStore.subscribe((s, prev) => {
  if (s.ground !== prev.ground) useRouteStore.getState().onGroundModeChange();
});

let deepLinkApplied = false;

/**
 * Applies `?to=` / `?class=` once the world is drawn. Returns true if a destination was set.
 * Links that match nothing (`?to=zzzz`, `?class=garbage`, `?from=ZZZ`) or are blank show a short
 * "Couldn't find …" notice and are removed from the URL (NAV-12, GAME-14).
 */
export function applyDeepLink(): boolean {
  if (deepLinkApplied) return false;
  const c = getNavContext();
  if (!c) return false;
  deepLinkApplied = true;
  const search = window.location.search;
  const link = parseDeepLink(search);
  const drop: LinkParam[] = blankLinkParams(search);
  const missing: string[] = [];
  const fromMissing = useWorldStore.getState().fromMissing;
  if (fromMissing) {
    drop.push('from');
    missing.push(fromMissing);
  }
  let target: { id: string; room?: string } | null = null;
  if (link.class && !link.to) {
    const p = parseRoom(link.class, (code) => resolveBuildingCode(c, code));
    if (p.building) target = { id: p.building.id, ...(p.room ? { room: p.room } : {}) };
    else {
      drop.push('class');
      missing.push(link.class);
    }
  } else if (link.to) {
    // A room ("?to=CLH 110", "?to=R S137"): a known building code followed by a room with a number.
    const room = parseRoom(link.to, (code) => resolveBuildingCode(c, code));
    const b =
      (room.building && /\d/.test(room.room) ? room.building : null) ??
      findBuildingByQuery(c.buildings, link.to) ??
      c.search.search(link.to, { limit: 1 })[0]?.item.data ??
      null;
    if (b)
      target = {
        id: b.id,
        ...(b === room.building && /\d/.test(room.room) ? { room: room.room } : {}),
      };
    else {
      drop.push('to');
      missing.push(link.to);
    }
  }
  if (drop.length > 0) {
    try {
      const next = window.location.pathname + removeLinkParams(search, drop) + window.location.hash;
      window.history.replaceState(null, '', next);
    } catch {
      // history unavailable: the URL is a convenience only.
    }
  }
  if (missing.length > 0) useModeStore.getState().setNotice(notFoundMessage(missing));
  if (!target) return false;
  useRouteStore.setState({ stepFree: link.stepFree });
  useRouteStore.getState().setDestination(target.id, target.room);
  // Opened with a route: turn the player (and camera) to set off along it instead of facing the
  // building they start at (GAME-11), unless they are already at the destination.
  const { route, here } = useRouteStore.getState();
  if (route && route.polyline.length >= 2 && !here) {
    const p = usePlayerStore.getState().position;
    const start = route.polyline[0]!;
    if (Math.hypot(p.x - start[0], p.z - start[1]) < 1) {
      teleportFacing({ x: p.x, z: p.z, heading: routeHeading(route.polyline) });
    }
  }
  return true;
}

let stationsRequested = false;

/** Loads the subway stations for the "Start from" menu (once). */
export function ensureStations(): void {
  if (stationsRequested) return;
  stationsRequested = true;
  void loadStations().then((stations) => {
    if (stations.length > 0) useRouteStore.getState().setStations(stations);
    else stationsRequested = false; // offline: try again next time the menu opens
  });
}
