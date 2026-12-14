import { useMemo } from 'react';
import { useRouteStore } from '../../route/routeStore';
import type { Pt, Vec2 } from './mapMath';

export interface MinimapRoute {
  /** Route polyline in the shared frame: [x, z] points. */
  route: readonly Pt[] | undefined;
  /** Destination (entrance point if the route has one, else the building centroid). */
  destination: Vec2 | undefined;
  /** Picks a building as the destination ("Directions" on the big map). */
  selectBuilding: (id: string) => void;
}

interface RouteLike {
  polyline: readonly Pt[];
}

interface Inputs {
  status: string;
  route: RouteLike | null;
  destination: { centroid: Vec2 } | null;
  remaining: readonly Pt[] | undefined;
}

/**
 * What the minimap draws, given the navigation state (pure, for tests): the part of the route still
 * ahead while navigating (the full route before that), the entrance as the destination marker
 * (the centroid when there is no route), and nothing once navigation ended or the player arrived.
 */
export function minimapRouteFrom(s: Inputs): Pick<MinimapRoute, 'route' | 'destination'> {
  if (!s.destination || s.status === 'idle' || s.status === 'arrived') {
    return { route: undefined, destination: undefined };
  }
  const full = s.route?.polyline;
  const route =
    s.status === 'navigating' && s.remaining && s.remaining.length >= 2 ? s.remaining : full;
  const end = full && full.length > 0 ? full[full.length - 1] : undefined;
  const destination: Vec2 = end ? { x: end[0], z: end[1] } : s.destination.centroid;
  return { route: route && route.length >= 2 ? route : undefined, destination };
}

const selectBuilding = (id: string) => useRouteStore.getState().setDestination(id);

/**
 * Where the minimap gets the active route from when it is not given `route` / `destination` props.
 * Each field is selected separately so the minimap does not re-render on unrelated store changes.
 */
export function useMinimapRoute(): MinimapRoute {
  const status = useRouteStore((s) => s.status);
  const route = useRouteStore((s) => s.route);
  const destination = useRouteStore((s) => s.destination);
  const remaining = useRouteStore((s) => s.progress?.remainingPolyline);
  return useMemo(
    () => ({ ...minimapRouteFrom({ status, route, destination, remaining }), selectBuilding }),
    [status, route, destination, remaining],
  );
}
