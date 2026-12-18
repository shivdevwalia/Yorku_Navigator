import { useRouteStore } from '../../route/routeStore';

/** The building a quest last routed to (so "Stop" only clears a route the quest made). */
let questDestination: string | null = null;

/** Routes to a building (used by quests). */
export function routeTo(id: string): void {
  questDestination = id;
  useRouteStore.getState().setDestination(id);
}

/** Clears the quest's route and destination card, if the current route is still the quest's. */
export function clearQuestRoute(): void {
  const r = useRouteStore.getState();
  if (questDestination && r.destination?.id === questDestination) r.cancel();
  questDestination = null;
}
