/**
 * "Start from" places: where a route begins when it is not the player's own position.
 * A place is a subway station (from `pois.json`) or a building; it has one or more points
 * (entrances) and the route is planned from whichever gives the quickest walk.
 *
 * Pure logic (except `loadStations`, which fetches one small file).
 */
import { SearchIndex, normalizeText } from '../core/search';
import { buildingToSearchItem } from '../core/search';
import type { Building } from '../core/data';
import { routableEntrances } from '../core/route';
import type { WorldBuilding } from '../world/worldData';
import { findBuildingByQuery } from './deeplink';

export interface StartPoint {
  x: number;
  z: number;
}

export interface StartPlace {
  /** Building id, or `station:<slug>` for a subway station. */
  id: string;
  name: string;
  kind: 'station' | 'building';
  /** Entrances to leave from (never empty). */
  points: StartPoint[];
  /** Short text for the URL (`?from=`): the building code or id, or the station slug. */
  ref: string;
}

/** Station entrances this close (m) to the station point belong to it. */
const STATION_ENTRANCE_RADIUS = 150;

interface Poi {
  kind: string;
  name: string | null;
  x: number;
  z: number;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readPois(raw: unknown): Poi[] {
  const list = (raw as { pois?: unknown } | null)?.pois;
  if (!Array.isArray(list)) return [];
  const out: Poi[] = [];
  for (const p of list as Record<string, unknown>[]) {
    if (p && typeof p.kind === 'string' && isNum(p.x) && isNum(p.z)) {
      out.push({ kind: p.kind, name: typeof p.name === 'string' ? p.name : null, x: p.x, z: p.z });
    }
  }
  return out;
}

/** Names people use for a station, besides its own name. */
const STATION_ALIASES: Record<string, string[]> = {
  'york university': ['york u', 'york u station', 'york university station', 'york subway'],
  'pioneer village': ['pioneer village station', 'pioneer subway', 'pioneer'],
};

/**
 * Subway stations from `pois.json`: the station's surface entrances if the file has them
 * (`subway_entrance` within 150 m), otherwise the station point itself (it is snapped to the
 * walking network when a route is planned).
 */
export function stationsFromPois(raw: unknown): StartPlace[] {
  const pois = readPois(raw);
  const entrances = pois.filter((p) => p.kind === 'subway_entrance');
  const out: StartPlace[] = [];
  for (const p of pois) {
    if (p.kind !== 'subway_station' || !p.name) continue;
    const near = entrances
      .filter((e) => Math.hypot(e.x - p.x, e.z - p.z) <= STATION_ENTRANCE_RADIUS)
      .map((e) => ({ x: e.x, z: e.z }));
    const slug = `${normalizeText(p.name).replace(/ /g, '-')}-station`;
    out.push({
      id: `station:${slug}`,
      name: `${p.name} subway station`,
      kind: 'station',
      points: near.length > 0 ? near : [{ x: p.x, z: p.z }],
      ref: slug,
    });
  }
  // The campus's own station (York University) first, then the rest by name.
  const rank = (s: StartPlace) => (s.name.startsWith('York University') ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/**
 * A building as a start place: its real entrances (any entrance when none is surveyed). Doors that
 * cannot be reached from outside (connecting doors inside a neighbour's walls) are left out.
 */
export function buildingPlace(
  b: Pick<WorldBuilding, 'id' | 'name' | 'code' | 'centroid' | 'entrances'>,
): StartPlace {
  const doors = routableEntrances(b.entrances);
  const real = doors.filter((e) => !e.synthetic);
  const pool = real.length > 0 ? real : doors;
  const points =
    pool.length > 0
      ? pool.map((e) => ({ x: e.x, z: e.z }))
      : [{ x: b.centroid.x, z: b.centroid.z }];
  return { id: b.id, name: b.name, kind: 'building', points, ref: b.code ?? b.id };
}

/** Station named by `query` ("york university station", "Pioneer Village", "subway"...), or null. */
export function matchStation(query: string, stations: readonly StartPlace[]): StartPlace | null {
  const q = normalizeText(query)
    .replace(/ (subway )?station$/, '')
    .replace(/ subway$/, '');
  if (!q) return null;
  const withStationWord = /\b(station|subway)\b/.test(normalizeText(query));
  for (const s of stations) {
    const base = normalizeText(s.name).replace(/ subway station$/, '');
    const names = [base, ...(STATION_ALIASES[base] ?? [])].map((n) => n.replace(/ station$/, ''));
    if (names.includes(q)) return s;
    // "york u subway", "the york station"
    if (withStationWord && names.some((n) => n.startsWith(q) && q.length >= 4)) return s;
  }
  return null;
}

/**
 * Resolves a `?from=` value: a station, then an exact code / id / name, then the best search hit
 * (so aliases and nicknames work: "Osgoode", "TEL", "Student Centre").
 */
export function resolveStartQuery(
  query: string,
  buildings: readonly WorldBuilding[],
  stations: readonly StartPlace[],
  search?: Pick<SearchIndex<WorldBuilding>, 'search'>,
): StartPlace | null {
  const q = query.trim();
  if (!q) return null;
  const station = matchStation(q, stations);
  if (station) return station;
  const exact = findBuildingByQuery(buildings, q);
  if (exact) return buildingPlace(exact);
  const index =
    search ??
    new SearchIndex<WorldBuilding>(
      buildings
        .filter((b) => b.named)
        .map((b) => ({
          ...buildingToSearchItem({
            id: b.id,
            name: b.name,
            code: b.code,
            aliases: b.aliases ?? [],
          } as Building),
          data: b,
        })),
    );
  const hit = index.search(q, { limit: 1 })[0]?.item.data;
  return hit ? buildingPlace(hit) : null;
}

/** Fetches `pois.json` and returns its subway stations; an empty list if it cannot be read. */
export async function loadStations(
  baseUrl: string = `${import.meta.env.BASE_URL}data/`,
): Promise<StartPlace[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${baseUrl}pois.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return stationsFromPois(await res.json());
    } catch {
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  return [];
}
