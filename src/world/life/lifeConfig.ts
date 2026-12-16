/** Ambient-life settings: how many of each agent per quality level, and the `?life=0` switch. */
import type { Quality } from '../quality';

export interface LifeCounts {
  pedestrians: number;
  buses: number;
  cars: number;
  flocks: number;
  birdsPerFlock: number;
}

export const LIFE_COUNTS: Record<Quality, LifeCounts> = {
  high: { pedestrians: 110, buses: 3, cars: 8, flocks: 4, birdsPerFlock: 6 },
  low: { pedestrians: 45, buses: 2, cars: 4, flocks: 2, birdsPerFlock: 5 },
};

/** Navgraph edge kinds people walk on. */
export const WALK_KINDS: ReadonlySet<string> = new Set([
  'footway',
  'sidewalk',
  'path',
  'plaza',
  'cycleway',
  'crossing',
  'connector',
  'steps',
]);

/** Navgraph edge kinds vehicles drive on (public roads; not parking-lot service lanes). */
export const ROAD_KINDS: ReadonlySet<string> = new Set(['road']);

/** `?life=0` turns off pedestrians, traffic and birds (for before/after measurements). */
export function lifeDisabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('life') === '0';
  } catch {
    return false;
  }
}
