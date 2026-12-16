/**
 * OSM maps bus shelters as tiny buildings (`building=shelter`). With props on, a proper shelter prop
 * stands there instead, so the generic box is hidden (mesh and collision); the prop's back wall
 * blocks walking. With `?props=0` the boxes stay.
 */
import type { WorldBuilding } from '../worldData';

/** Prop shelter length along its axis (m); longer mapped shelters get a run of them. */
export const SHELTER_UNIT = 3.6;
/** Never more than this many props per mapped shelter. */
export const MAX_SHELTER_RUN = 6;

export function isShelterBox(b: { buildingType?: string }): boolean {
  return b.buildingType === 'shelter';
}

/** Offsets (m) along the axis, centred, for a mapped shelter of the given length. */
export function shelterRunOffsets(length: number): number[] {
  const n = Math.min(MAX_SHELTER_RUN, Math.max(1, Math.round(length / SHELTER_UNIT)));
  const step = n > 1 ? Math.max(SHELTER_UNIT, length / n) : 0;
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * step);
}

/**
 * The building list for the generic mesh with shelter boxes emptied (same index and order, like
 * `withoutLandmarks`, so shader building indices and highlights keep matching).
 */
export function withoutShelterBoxes(buildings: readonly WorldBuilding[]): WorldBuilding[] {
  return buildings.map((b) =>
    isShelterBox(b) ? { ...b, outline: [], holes: [], parts: [], height: 0, area: 0 } : b,
  );
}
