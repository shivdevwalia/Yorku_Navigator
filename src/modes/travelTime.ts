import { durationForSpeed } from '../core/route';
import { BIKE_CRUISE } from './bike';
import type { Mode } from './modeTransitions';

interface RouteTimes {
  length: number;
  stepsLength: number;
  duration: number;
}

/** Estimated seconds for a route in the current mode (biking uses the cruise speed; stairs are walked). */
export function travelDuration(route: RouteTimes, mode: Mode): number {
  return mode === 'bike' ? durationForSpeed(route, BIKE_CRUISE) : route.duration;
}

/** Scale a remaining walking-time estimate to the current mode. */
export function scaleRemaining(remainingWalk: number, route: RouteTimes, mode: Mode): number {
  if (mode !== 'bike' || route.duration <= 0) return remainingWalk;
  return (remainingWalk * travelDuration(route, mode)) / route.duration;
}

export const travelVerb = (mode: Mode): string => (mode === 'bike' ? 'by bike' : 'on foot');
