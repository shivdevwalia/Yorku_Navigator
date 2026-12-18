/**
 * Search-bar data source: the loaded campus (buildings, rooms) plus venues from `pois.json`,
 * fetched once the first time the search box is used.
 */
import { create } from 'zustand';
import { createVenueSearch, searchPlaces, suggestionRows, venuesFromPois } from '../../core/places';
import type { PlaceRow, Venue } from '../../core/places';
import type { SearchIndex } from '../../core/search';
import { getNavContext } from '../../route/routeStore';
import { resolveBuildingCode } from '../../route/classResolve';
import type { WorldBuilding } from '../../world/worldData';

export type Row = PlaceRow<WorldBuilding>;

interface VenueState {
  index: SearchIndex<Venue<WorldBuilding>> | null;
  /** The building list the index was built for (rebuilt if the world reloads). */
  forBuildings: unknown;
}

/** Venue index; components subscribe so results refresh once `pois.json` arrives. */
export const useVenueStore = create<VenueState>(() => ({ index: null, forBuildings: null }));

let loading = false;

/** Starts loading the venues (shops, food…) if not done yet. Safe to call often. */
export function ensureVenues(): void {
  const c = getNavContext();
  if (!c || loading) return;
  if (useVenueStore.getState().forBuildings === c.buildings) return;
  loading = true;
  const named = c.buildings.filter((b) => b.named);
  void (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}data/pois.json`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const venues = venuesFromPois(await res.json(), named);
        useVenueStore.setState({ index: createVenueSearch(venues), forBuildings: c.buildings });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
    loading = false;
  })();
}

/** Rows for a query; the featured places when it is empty. */
export function placeRows(
  query: string,
  limit: number,
  venues: SearchIndex<Venue<WorldBuilding>> | null,
): Row[] {
  const c = getNavContext();
  if (!c) return [];
  if (!query.trim())
    return suggestionRows(
      c.buildings.filter((b) => b.named),
      limit,
    );
  return searchPlaces({
    query,
    buildings: c.search,
    venues,
    resolveCode: (code) => resolveBuildingCode(c, code),
    limit,
  });
}
