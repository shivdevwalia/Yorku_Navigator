import type { Pt, Vec2 } from './mapMath';

export interface MinimapRoute {
  /** Route polyline in the shared frame: [x, z] points. */
  route: readonly Pt[] | undefined;
  /** Destination (building centroid) in the shared frame. */
  destination: Vec2 | undefined;
}

/**
 * Where the minimap gets the active route from when it is not given `route` / `destination` props.
 *
 * TODO(navigation): wire this to the navigation agent's store once it is merged. Expected shape:
 *
 *   import { useRouteStore } from '../../route/routeStore';
 *   const route = useRouteStore((s) => s.route?.polyline);          // [x, z][]
 *   const destination = useRouteStore((s) => s.destination?.centroid); // { x, z }
 *   return { route, destination };
 *
 * (Select the two fields separately, as above, so the minimap does not re-render on unrelated
 * store changes.) Until then there is no route.
 */
export function useMinimapRoute(): MinimapRoute {
  return { route: undefined, destination: undefined };
}
