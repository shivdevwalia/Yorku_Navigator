import { pointInCourtyard } from './geometry';
import type { GameBuilding } from './types';

export const VISIT_RADIUS = 6;
export const VISIT_DWELL = 1;

/** True when the player is near one of the building's entrances or inside its courtyard. */
export function isNearBuilding(x: number, z: number, b: GameBuilding): boolean {
  for (const e of b.entrances) {
    if (Math.hypot(e.x - x, e.z - z) <= VISIT_RADIUS) return true;
  }
  return pointInCourtyard(x, z, b);
}

/**
 * Detects visits: the player must stay near a building for `VISIT_DWELL` seconds. A visit event
 * fires once per stay; leaving the zone re-arms it (so quests can ask for a fresh visit).
 */
export class VisitTracker {
  private dwell = new Map<string, number>();
  private fired = new Set<string>();
  private grid = new Map<string, GameBuilding[]>();
  private static readonly CELL = 64;

  constructor(buildings: readonly GameBuilding[]) {
    const c = VisitTracker.CELL;
    for (const b of buildings) {
      const keys = new Set<string>();
      const pts = [...b.entrances, ...(b.holes.length ? b.holes.flat() : [])];
      for (const p of pts) {
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            keys.add(`${Math.floor(p.x / c) + dx},${Math.floor(p.z / c) + dz}`);
          }
        }
      }
      for (const k of keys) {
        const list = this.grid.get(k);
        if (list) list.push(b);
        else this.grid.set(k, [b]);
      }
    }
  }

  /** Advances by `dt` seconds with the player at (x, z); returns ids visited just now. */
  update(x: number, z: number, dt: number): string[] {
    const c = VisitTracker.CELL;
    const cand = this.grid.get(`${Math.floor(x / c)},${Math.floor(z / c)}`) ?? [];
    const near = new Set<string>();
    const events: string[] = [];
    for (const b of cand) {
      if (!isNearBuilding(x, z, b)) continue;
      near.add(b.id);
      if (this.fired.has(b.id)) continue;
      const t = (this.dwell.get(b.id) ?? 0) + dt;
      if (t >= VISIT_DWELL) {
        this.fired.add(b.id);
        this.dwell.delete(b.id);
        events.push(b.id);
      } else this.dwell.set(b.id, t);
    }
    for (const id of [...this.dwell.keys()]) if (!near.has(id)) this.dwell.delete(id);
    for (const id of [...this.fired]) if (!near.has(id)) this.fired.delete(id);
    return events;
  }
}
