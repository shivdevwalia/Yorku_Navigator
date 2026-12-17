/**
 * What the search bar shows: rooms ("CLH 110"), buildings, and venues inside buildings
 * ("Starbucks — York Lanes", from `pois.json`). Pure: the caller passes the building search index
 * and a code resolver, so this can be unit-tested without the world.
 */
import { parseRoomQuery, floorLabel, formatLocation } from './room';
import { SearchIndex, featuredPlaces, normalizeText } from './search';
import type { SearchResult } from './search';

/** The building fields this module needs (WorldBuilding and test fixtures both fit). */
export interface PlaceBuilding {
  id: string;
  name: string;
  code: string | null;
  aliases?: readonly string[];
  outline: readonly { x: number; z: number }[];
  centroid: { x: number; z: number };
}

export interface PlaceRow<B> {
  /** Unique per row (React key). */
  key: string;
  kind: 'room' | 'building' | 'venue';
  building: B;
  /** Main text: "CLH 110", "Vari Hall", "Starbucks". */
  title: string;
  /** Second text: "Curtis Lecture Halls · Floor ~1", "in York Lanes"; '' for plain buildings. */
  detail: string;
  /** Chip: the building code, or null. */
  code: string | null;
  /** Room to show on the destination card (room rows only). */
  room?: string;
}

// ---------- venues (shops, food, banks, libraries inside buildings) ----------

export interface Venue<B> {
  name: string;
  kind: string;
  building: B;
}

/** POI kinds that are places people walk to and that sit inside buildings. */
const VENUE_KINDS = new Set(['food', 'shop', 'bank', 'library', 'gallery', 'health']);
/** A venue outside every footprint belongs to the nearest building within this distance (m). */
const VENUE_NEAR_M = 25;

function pointInRing(x: number, z: number, ring: readonly { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function distToRing(x: number, z: number, ring: readonly { x: number; z: number }[]): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz)));
  }
  return best;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Named venues from `pois.json`, each tied to the building it is in (or right next to). One entry
 * per name and building: four Tim Hortons in four buildings stay four, two in one building are one.
 */
export function venuesFromPois<B extends PlaceBuilding>(
  raw: unknown,
  buildings: readonly B[],
): Venue<B>[] {
  const list = (raw as { pois?: unknown } | null)?.pois;
  if (!Array.isArray(list)) return [];
  const out: Venue<B>[] = [];
  const seen = new Set<string>();
  for (const p of list as Record<string, unknown>[]) {
    if (!p || typeof p.kind !== 'string' || !VENUE_KINDS.has(p.kind)) continue;
    if (typeof p.name !== 'string' || !p.name.trim() || !isNum(p.x) || !isNum(p.z)) continue;
    const x = p.x;
    const z = p.z;
    let building = buildings.find((b) => b.outline.length >= 3 && pointInRing(x, z, b.outline));
    if (!building) {
      let bestD = VENUE_NEAR_M;
      for (const b of buildings) {
        if (b.outline.length < 3) continue;
        const d = distToRing(x, z, b.outline);
        if (d < bestD) {
          bestD = d;
          building = b;
        }
      }
    }
    if (!building) continue;
    const name = p.name.trim();
    // The library POI inside Steacie *is* Steacie: the building row already covers it.
    const own = [building.name, ...(building.aliases ?? [])].map(normalizeText);
    if (own.includes(normalizeText(name))) continue;
    const key = `${normalizeText(name)}@${building.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, kind: p.kind, building });
  }
  return out;
}

export function createVenueSearch<B extends PlaceBuilding>(
  venues: readonly Venue<B>[],
): SearchIndex<Venue<B>> {
  return new SearchIndex<Venue<B>>(
    venues.map((v, i) => ({ id: `venue:${i}`, name: v.name, type: 'venue', data: v })),
  );
}

// ---------- rows ----------

function buildingRow<B extends PlaceBuilding>(b: B): PlaceRow<B> {
  return { key: b.id, kind: 'building', building: b, title: b.name, detail: '', code: b.code };
}

/** Rows for the empty search box: the featured places. */
export function suggestionRows<B extends PlaceBuilding>(
  buildings: readonly B[],
  limit = 8,
): PlaceRow<B>[] {
  return featuredPlaces(buildings, limit).map(buildingRow);
}

export interface PlaceSearchInput<B extends PlaceBuilding> {
  query: string;
  buildings: SearchIndex<B>;
  venues?: SearchIndex<Venue<B>> | null;
  /** Maps a building code or alias to a building ("CLH", "R S"), for rooms. */
  resolveCode: (code: string) => B | null;
  limit?: number;
}

/**
 * Search-bar rows, best first: a room row when the query names a room ("CLH 110"), then buildings,
 * then venues. Venues only rank above buildings when they match better (an exact "Starbucks" beats
 * a fuzzy building).
 */
export function searchPlaces<B extends PlaceBuilding>(input: PlaceSearchInput<B>): PlaceRow<B>[] {
  const limit = input.limit ?? 8;
  const q = input.query.trim();
  if (!q) return [];
  const rows: PlaceRow<B>[] = [];

  const room = parseRoomQuery(q, input.resolveCode, (b) => b.code);
  if (room?.building) {
    const b = room.building;
    const floor = floorLabel(room.room);
    const label = formatLocation({ buildingText: b.code ?? room.buildingText, room: room.room });
    rows.push({
      key: `room:${b.id}:${room.room}`,
      kind: 'room',
      building: b,
      title: label,
      detail: [b.name, floor].filter(Boolean).join(' · '),
      code: null,
      room: room.room,
    });
  }

  type Ranked = { score: number; row: PlaceRow<B> };
  const ranked: Ranked[] = [];
  const fromBuildings: SearchResult<B>[] = input.buildings.search(q, { limit });
  for (const r of fromBuildings) {
    if (r.item.data) ranked.push({ score: r.score, row: buildingRow(r.item.data) });
  }
  const fromVenues = input.venues ? input.venues.search(q, { limit, dedupe: false }) : [];
  const bestBuilding = fromBuildings[0]?.score ?? Infinity;
  for (const r of fromVenues) {
    const v = r.item.data;
    if (!v) continue;
    // A building that matched for real beats any fuzzy venue guess ("Pool" is Tait McKenzie).
    if (r.match === 'fuzzy' && bestBuilding < 4) continue;
    ranked.push({
      // Ties go to the building.
      score: r.score + 0.5,
      row: {
        key: `${r.item.id}`,
        kind: 'venue',
        building: v.building,
        title: v.name,
        detail: `in ${v.building.name}`,
        code: v.building.code,
      },
    });
  }
  ranked.sort((a, b) => a.score - b.score);
  for (const r of ranked) rows.push(r.row);
  return rows.slice(0, limit);
}

/** A hint for queries that look like a room without a building ("110"). */
export function noMatchHint(query: string): string | null {
  return /^\s*[A-Za-z]?\d{1,4}[A-Za-z]?\s*$/.test(query)
    ? 'Add the building code to find a room, e.g. “CLH 110”.'
    : null;
}
