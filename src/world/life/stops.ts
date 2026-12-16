/**
 * Bus stops: shelter positions snapped to the nearest road edge. A bus slows toward the next stop
 * ahead on its edge, waits 5–10 s, then carries on. Pure logic.
 */
import { closestPointOnSegment } from '../collision';
import type { LifeGraph, Walker } from './lifeGraph';

export interface BusStop {
  id: number;
  edge: number;
  /** Distance (m) from the edge's node a. */
  d: number;
}

export interface StopIndex {
  byEdge: Map<number, BusStop[]>;
  count: number;
}

export const STOP_MAX_DIST = 14;
export const STOP_DWELL_MIN = 5;
export const STOP_DWELL_MAX = 10;
/** Distance (m) before a stop at which a bus starts slowing. */
export const STOP_APPROACH = 14;

/** Snaps each point (shelter) to the closest edge point within `maxDist`; one stop per ~12 m. */
export function buildStops(
  graph: LifeGraph,
  points: readonly { x: number; z: number }[],
  maxDist = STOP_MAX_DIST,
): StopIndex {
  const byEdge = new Map<number, BusStop[]>();
  let count = 0;
  for (const p of points) {
    let best = Infinity;
    let bestEdge = -1;
    let bestD = 0;
    graph.edges.forEach((e, ei) => {
      for (let i = 0; i + 3 < e.pts.length; i += 2) {
        const a = { x: e.pts[i]!, z: e.pts[i + 1]! };
        const b = { x: e.pts[i + 2]!, z: e.pts[i + 3]! };
        const c = closestPointOnSegment(p, a, b);
        const dist = Math.hypot(c.x - p.x, c.z - p.z);
        if (dist < best) {
          best = dist;
          bestEdge = ei;
          bestD = e.cum[i / 2]! + Math.hypot(c.x - a.x, c.z - a.z);
        }
      }
    });
    if (bestEdge < 0 || best > maxDist) continue;
    const list = byEdge.get(bestEdge) ?? [];
    if (list.some((s) => Math.abs(s.d - bestD) < 12)) continue; // one stop per cluster of shelters
    const edgeLen = graph.edges[bestEdge]!.length;
    list.push({ id: count++, edge: bestEdge, d: Math.min(edgeLen, Math.max(0, bestD)) });
    byEdge.set(bestEdge, list);
  }
  return { byEdge, count };
}

export interface NextStop {
  stop: BusStop;
  /** Distance (m) still to travel to reach it. */
  ahead: number;
}

/** Nearest stop ahead of the walker on its current edge, skipping `skipId` (the one just served). */
export function nextStop(
  index: StopIndex,
  graph: LifeGraph,
  w: Walker,
  skipId: number,
): NextStop | null {
  const list = index.byEdge.get(w.edge);
  if (!list) return null;
  const len = graph.edges[w.edge]!.length;
  let best: NextStop | null = null;
  for (const stop of list) {
    if (stop.id === skipId) continue;
    const ahead = (w.fwd ? stop.d : len - stop.d) - w.s;
    if (ahead < -0.01) continue;
    if (!best || ahead < best.ahead) best = { stop, ahead };
  }
  return best;
}

export function dwellTime(rng: () => number): number {
  return STOP_DWELL_MIN + rng() * (STOP_DWELL_MAX - STOP_DWELL_MIN);
}

/** Speed fraction (0.12–1) for a bus `ahead` metres before a stop. */
export function approachFactor(ahead: number): number {
  return Math.min(1, Math.max(0.12, ahead / STOP_APPROACH));
}
