/**
 * Navigation state. The minimap and the UI read this store.
 *
 *  - `destination`, `route`, `status`: see the project docs; `route` is the route as planned
 *    (it is not trimmed while walking, `progress.remainingPolyline` is).
 *  - `progress`: live numbers while a route exists (updated about 4 times a second).
 */
import { create } from 'zustand';
import { usePlayerStore } from '../player/playerStore';
import { highlightBuilding, useWorldStore } from '../world/worldStore';
import type { WorldBuilding } from '../world/worldData';
import { buildDeepLinkSearch, findBuildingByQuery, parseDeepLink } from './deeplink';
import {
  buildNavContextFromWorld,
  failureMessage,
  planToBuilding,
  toStoreRoute,
} from './navContext';
import type { NavContext, StoreRoute } from './navContext';
import { routeRuntime, teleport, flight } from './runtime';

export interface RouteDestination {
  id: string;
  name: string;
  code: string | null;
  centroid: { x: number; z: number };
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
  /** Avoid steps (the "Step-free route" toggle). */
  stepFree: boolean;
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

  setDestination: (id: string | null) => void;
  setStepFree: (stepFree: boolean) => void;
  start: () => void;
  cancel: () => void;
  /** Plan again from the player's current position (same destination). */
  reroute: () => void;
  teleportToDestination: () => void;
  startFlight: () => void;
  stopFlight: () => void;
  setProgress: (p: RouteProgress | null) => void;
  arrive: () => void;
  finishArrival: () => void;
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

function syncUrl(destination: RouteDestination | null, stepFree: boolean): void {
  try {
    const next =
      window.location.pathname +
      buildDeepLinkSearch(window.location.search, destination, stepFree) +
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

function plan(b: WorldBuilding, stepFree: boolean): Planned {
  const c = getNavContext();
  if (!c) {
    return {
      route: null,
      status: 'no-route',
      message: 'The map is still loading.',
      approximateEntrance: false,
    };
  }
  const result = planToBuilding(c, playerStart(), b, { stepFree });
  if (!result.ok) {
    let message = failureMessage(result.reason, b.name);
    if (stepFree && result.reason === 'no-path') {
      message = `No step-free route to ${b.name}. Try turning off "Step-free route".`;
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

const idle = {
  destination: null,
  route: null,
  status: 'idle' as RouteStatus,
  message: null,
  started: false,
  progress: null,
  flying: false,
  approximateEntrance: false,
};

export const useRouteStore = create<RouteState>((set, get) => ({
  ...idle,
  stepFree: false,

  setDestination(id) {
    flight.active = false;
    if (id === null) {
      set(idle);
      highlightBuilding(null);
      syncUrl(null, false);
      routeRuntime.routeVersion++;
      return;
    }
    const b = getNavContext()?.byId.get(id);
    if (!b) return;
    const { stepFree } = get();
    set({ ...idle, destination: toDestination(b), status: 'routing' });
    highlightBuilding(b.id);
    const planned = plan(b, stepFree);
    routeRuntime.routeVersion++;
    routeRuntime.along = 0;
    set({ ...planned, progress: null });
    syncUrl(toDestination(b), stepFree);
  },

  setStepFree(stepFree) {
    set({ stepFree });
    const d = get().destination;
    if (d) {
      get().setDestination(d.id);
    }
  },

  start: () => {
    if (get().route) set({ started: true });
  },

  cancel: () => get().setDestination(null),

  reroute() {
    const { destination, stepFree } = get();
    if (!destination) return;
    const b = getNavContext()?.byId.get(destination.id);
    if (!b) return;
    const planned = plan(b, stepFree);
    routeRuntime.routeVersion++;
    routeRuntime.along = 0;
    set({ ...planned, progress: null });
  },

  teleportToDestination() {
    const { route, destination } = get();
    if (!destination) return;
    let x = destination.centroid.x;
    let z = destination.centroid.z;
    let heading = Math.PI;
    if (route && route.polyline.length >= 2) {
      const pl = route.polyline;
      const end = pl[pl.length - 1]!;
      // Stand a few metres before the entrance, on the path, looking at the door.
      let acc = 0;
      let stand = end;
      for (let i = pl.length - 1; i > 0 && acc < 3; i--) {
        const a = pl[i - 1]!;
        const b = pl[i]!;
        const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (acc + seg >= 3) {
          const t = (3 - acc) / seg;
          stand = [b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t];
          acc = 3;
        } else {
          stand = a;
          acc += seg;
        }
      }
      x = stand[0];
      z = stand[1];
      heading = Math.atan2(end[0] - x, end[1] - z);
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
    teleport.request = { x, z, heading };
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
    set(idle);
    highlightBuilding(null);
    syncUrl(null, false);
    routeRuntime.routeVersion++;
  },
}));

/** Search results for the search bar (named buildings; best match first). */
export function searchDestinations(query: string, limit = 8): WorldBuilding[] {
  const c = getNavContext();
  if (!c) return [];
  const q = query.trim();
  if (!q) {
    // Suggestions: the biggest named, coded buildings.
    return c.buildings
      .filter((b) => b.named && b.code)
      .sort((a, b) => b.area - a.area)
      .slice(0, limit);
  }
  return c.search
    .search(q, { limit })
    .map((r) => r.item.data)
    .filter((b): b is WorldBuilding => !!b);
}

let deepLinkApplied = false;

/** Applies `?to=` once the world is drawn. Returns true if a destination was set. */
export function applyDeepLink(): boolean {
  if (deepLinkApplied) return false;
  const c = getNavContext();
  if (!c) return false;
  deepLinkApplied = true;
  const link = parseDeepLink(window.location.search);
  if (!link.to) return false;
  const b =
    findBuildingByQuery(c.buildings, link.to) ??
    c.search.search(link.to, { limit: 1 })[0]?.item.data ??
    null;
  if (!b) return false;
  useRouteStore.setState({ stepFree: link.stepFree });
  useRouteStore.getState().setDestination(b.id);
  return true;
}
