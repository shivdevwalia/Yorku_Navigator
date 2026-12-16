import { useRouteStore } from '../../route/routeStore';

/** Routes to a building (used by quests). */
export function routeTo(id: string): void {
  useRouteStore.getState().setDestination(id);
}
