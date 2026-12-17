/**
 * Map label placement shared by the full-screen map and the plain 2D map: greedy, priority-ordered,
 * collision-avoided screen-space boxes. Pure (the caller measures text), so it is unit tested.
 */
import type { Vec2 } from './mapMath';

export interface Box {
  /** Centre, in CSS pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelCandidate<T = unknown> extends Box {
  text: string;
  data?: T;
}

/** True when two centred boxes overlap once each is grown by `pad` px on every side. */
export function boxesOverlap(a: Box, b: Box, pad = 0): boolean {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 + pad && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + pad
  );
}

/**
 * Places labels in the given order (highest priority first): a label is kept when it lies inside
 * the `width` × `height` view and does not overlap a reserved box or an already placed label.
 */
export function placeLabels<T>(
  candidates: readonly LabelCandidate<T>[],
  width: number,
  height: number,
  reserved: readonly Box[] = [],
  pad = 3,
): LabelCandidate<T>[] {
  const placed: LabelCandidate<T>[] = [];
  for (const c of candidates) {
    if (c.x - c.w / 2 < 0 || c.x + c.w / 2 > width || c.y - c.h / 2 < 0 || c.y + c.h / 2 > height)
      continue;
    if (reserved.some((r) => boxesOverlap(r, c, pad))) continue;
    if (placed.some((p) => boxesOverlap(p, c, pad))) continue;
    placed.push(c);
  }
  return placed;
}

/** Area-weighted centroid of a ring (falls back to the vertex mean for degenerate rings). */
export function ringCentroid(ring: readonly Vec2[]): Vec2 {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[j]!;
    const q = ring[i]!;
    const f = p.x * q.z - q.x * p.z;
    a += f;
    cx += (p.x + q.x) * f;
    cz += (p.z + q.z) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = Math.max(1, ring.length);
    return {
      x: ring.reduce((s, p) => s + p.x, 0) / n,
      z: ring.reduce((s, p) => s + p.z, 0) / n,
    };
  }
  return { x: cx / (3 * a), z: cz / (3 * a) };
}

/** Smallest footprint (m²) that gets a name on the full-screen map at this zoom. */
export function bigMapLabelMinArea(mPerPx: number): number {
  if (mPerPx > 5) return Infinity;
  if (mPerPx > 3) return 8000;
  if (mPerPx > 1.8) return 3000;
  if (mPerPx > 1) return 900;
  if (mPerPx > 0.6) return 250;
  return 0;
}
