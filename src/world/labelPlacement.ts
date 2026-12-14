import type { WorldBuilding } from './worldData';

/** Label priority: buildings with a code first (the landmarks people search for), then bigger footprints. */
export function labelRank(b: Pick<WorldBuilding, 'code' | 'area'>): number {
  return (b.code ? 1e7 : 0) + b.area;
}

export interface LabelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Minimum screen gap (px) between two labels. */
export const LABEL_GAP = 4;

/**
 * Greedy screen-space collision: returns true (and records the rect) when `r` overlaps nothing placed
 * so far. Visit candidates in priority order so lower-priority labels are the ones that get dropped.
 */
export function tryPlace(placed: LabelRect[], r: LabelRect, gap = LABEL_GAP): boolean {
  for (const p of placed) {
    if (r.x0 < p.x1 + gap && r.x1 > p.x0 - gap && r.y0 < p.y1 + gap && r.y1 > p.y0 - gap)
      return false;
  }
  placed.push(r);
  return true;
}
