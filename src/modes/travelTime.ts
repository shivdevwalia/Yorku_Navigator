import { durationForSpeed } from '../core/route';
import type { Mode } from './modeTransitions';

/**
 * Real riding pace (m/s, ~20 km/h) for the displayed bike times. Deliberately not the game's
 * `BIKE_CRUISE`: the game bike is faster than life, but the times shown must stay realistic (as the
 * walking times use `DEFAULT_WALK_SPEED`, not the game's jog).
 */
export const REAL_BIKE_SPEED = 5.5;

/** The part of a route the travel time needs (the store route has no `stepsLength`; it lists steps). */
export interface RouteTimes {
  length: number;
  duration: number;
  stepsLength?: number;
  steps?: readonly { kind: string; distance: number }[];
}

/** Metres of stairs on a route. */
export function stepsLengthOf(route: RouteTimes): number {
  if (route.stepsLength !== undefined) return route.stepsLength;
  return (route.steps ?? []).reduce((a, s) => a + (s.kind === 'steps' ? s.distance : 0), 0);
}

/** Estimated seconds for a route in the current mode (biking at a real pace; stairs are walked). */
export function travelDuration(route: RouteTimes, mode: Mode): number {
  return mode === 'bike'
    ? durationForSpeed({ length: route.length, stepsLength: stepsLengthOf(route) }, REAL_BIKE_SPEED)
    : route.duration;
}

/** Scale a remaining walking-time estimate to the current mode. */
export function scaleRemaining(remainingWalk: number, route: RouteTimes, mode: Mode): number {
  if (mode !== 'bike' || route.duration <= 0) return remainingWalk;
  return (remainingWalk * travelDuration(route, mode)) / route.duration;
}

export const travelVerb = (mode: Mode): string => (mode === 'bike' ? 'by bike' : 'on foot');
