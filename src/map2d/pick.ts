/** Pure logic for picking a place by clicking the plain 2D map. */

export const SNAP_MAX_M = 60;
export const LONG_PRESS_MS = 500;
export const TAP_SLOP_PX = 4;

export type MapPick =
  | { kind: 'building'; id: string }
  | { kind: 'point'; x: number; z: number; name: string }
  | { kind: 'none' };

interface PickDeps {
  /** Building under the point (with tolerance), if any. */
  buildingAt: (x: number, z: number) => { id: string } | null;
  /** Nearest walkway node within `maxDistance`, or null. */
  nearestNode: (
    x: number,
    z: number,
    maxDistance: number,
  ) => { x: number; z: number } | null;
}

/**
 * A click on a building picks that building; elsewhere it snaps to the nearest walkway node
 * (within SNAP_MAX_M) so the route starts on the network; too far from any walkway picks nothing.
 */
export function resolveMapPick(x: number, z: number, deps: PickDeps): MapPick {
  const b = deps.buildingAt(x, z);
  if (b) return { kind: 'building', id: b.id };
  const n = deps.nearestNode(x, z, SNAP_MAX_M);
  if (n) return { kind: 'point', x: n.x, z: n.z, name: 'Dropped pin' };
  return { kind: 'none' };
}

/** True when a press that lasted `ms` and moved `movedPx` counts as a long-press. */
export function isLongPress(ms: number, movedPx: number): boolean {
  return ms >= LONG_PRESS_MS && movedPx < TAP_SLOP_PX;
}
