/**
 * Fuzzy search over buildings (and later POIs) by name, code and aliases.
 *
 * Ranking, best first:
 *   0. exact code match            ("VH", "vh", "V H")
 *   1. exact name or alias match
 *   2. name/alias starts with the query            ("lasson" -> Lassonde Building)
 *   3. every query word is the start of a name/alias word, or a code prefix   ("scott lib")
 *   4. Fuse.js fuzzy match on name + aliases (typos)  ("lasonde", "scot library")
 */

import Fuse from 'fuse.js';
import type { Building } from './data';

/** Anything searchable. Buildings and POIs both map to this. */
export interface SearchItem<T = unknown> {
  id: string;
  name: string;
  /** Short code, e.g. "VH". Matched exactly (case/space-insensitive) and as a prefix. */
  code?: string | null;
  aliases?: readonly string[];
  /** Free-form category ("building", "poi", "food"...) for callers to filter on. */
  type?: string;
  /** Caller payload, returned untouched with each result. */
  data?: T;
}

export type MatchKind = 'code' | 'exact' | 'prefix' | 'words' | 'fuzzy';

export interface SearchResult<T = unknown> {
  item: SearchItem<T>;
  /** Lower is better. Integer part = ranking tier (0..4); fuzzy results add the Fuse score. */
  score: number;
  match: MatchKind;
}

export interface SearchOptions {
  /** Maximum number of results (default 8). */
  limit?: number;
  /** Only return items whose `type` is in this list. */
  types?: readonly string[];
  /** Merge results with the same name into one row (default true). */
  dedupe?: boolean;
}

/** Lower-case, strip diacritics and punctuation, collapse whitespace. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface Prepared<T> {
  item: SearchItem<T>;
  /** Normalized name followed by normalized aliases. */
  names: string[];
  /** Normalized words of every name/alias, flattened. */
  words: string[][];
  /** Normalized code without spaces, or ''. */
  code: string;
  order: number;
}

interface FuseDoc {
  i: number;
  name: string;
  aliases: string[];
}

function prepare<T>(item: SearchItem<T>, order: number): Prepared<T> {
  const names = [item.name, ...(item.aliases ?? [])].map(normalizeText).filter((s) => s !== '');
  return {
    item,
    names,
    words: names.map((n) => n.split(' ')),
    code: item.code ? normalizeText(item.code).replace(/ /g, '') : '',
    order,
  };
}

export class SearchIndex<T = unknown> {
  private prepared: Prepared<T>[] = [];
  private fuse: Fuse<FuseDoc> | null = null;

  constructor(items: readonly SearchItem<T>[] = []) {
    this.add(items);
  }

  get size(): number {
    return this.prepared.length;
  }

  /** Adds items (e.g. POIs). Items whose id already exists replace the old entry. */
  add(items: readonly SearchItem<T>[]): void {
    for (const item of items) {
      const existing = this.prepared.findIndex((p) => p.item.id === item.id);
      if (existing >= 0) this.prepared[existing] = prepare(item, this.prepared[existing]!.order);
      else this.prepared.push(prepare(item, this.prepared.length));
    }
    this.fuse = null; // rebuilt lazily on the next fuzzy query
  }

  search(query: string, options: SearchOptions = {}): SearchResult<T>[] {
    const limit = options.limit ?? 8;
    const q = normalizeText(query);
    if (q === '') return [];
    const qCompact = q.replace(/ /g, '');
    const qWords = q.split(' ');
    const typeOk = options.types ? new Set(options.types) : null;

    const hits = new Map<string, SearchResult<T>>();
    const consider = (p: Prepared<T>, score: number, match: MatchKind): void => {
      if (typeOk && !(p.item.type && typeOk.has(p.item.type))) return;
      const prev = hits.get(p.item.id);
      if (!prev || score < prev.score) hits.set(p.item.id, { item: p.item, score, match });
    };

    for (const p of this.prepared) {
      if (p.code !== '' && p.code === qCompact) {
        consider(p, 0, 'code');
        continue;
      }
      if (p.names.includes(q)) {
        consider(p, 1, 'exact');
        continue;
      }
      if (p.names.some((n) => n.startsWith(q))) {
        consider(p, 2, 'prefix');
        continue;
      }
      if (qCompact.length >= 2 && p.code !== '' && p.code.startsWith(qCompact)) {
        consider(p, 3, 'words');
        continue;
      }
      if (p.words.some((ws) => qWords.every((qw) => ws.some((w) => w.startsWith(qw))))) {
        consider(p, 3, 'words');
      }
    }

    // Fuzzy (typos) only for queries long enough to be meaningful; skip if we already have enough.
    if (qCompact.length >= 3) {
      const fuse = this.getFuse();
      for (const r of fuse.search(q)) {
        const p = this.prepared[r.item.i]!;
        const fuzzy = 4 + Math.min(r.score ?? 1, 0.999);
        consider(p, fuzzy, 'fuzzy');
      }
    }

    let ranked = [...hits.values()].sort((a, b) => {
      // Within the same tier, shorter names first (closer to what was typed), then stable order.
      const tierDiff = Math.floor(a.score) - Math.floor(b.score);
      if (tierDiff !== 0) return tierDiff;
      if (a.match === 'fuzzy' && b.match === 'fuzzy') return a.score - b.score;
      return a.item.name.length - b.item.name.length || a.item.name.localeCompare(b.item.name);
    });
    ranked = pruneNoise(ranked);
    return (options.dedupe === false ? ranked : dedupeByName(ranked)).slice(0, limit);
  }

  private getFuse(): Fuse<FuseDoc> {
    if (!this.fuse) {
      const docs: FuseDoc[] = this.prepared.map((p, i) => ({
        i,
        name: p.names[0] ?? '',
        aliases: p.names.slice(1),
      }));
      this.fuse = new Fuse(docs, {
        includeScore: true,
        threshold: 0.35,
        ignoreLocation: true,
        minMatchCharLength: 3,
        keys: [
          { name: 'name', weight: 2 },
          { name: 'aliases', weight: 1.5 },
        ],
      });
    }
    return this.fuse;
  }
}

/**
 * Drops fuzzy guesses once something real matched ("TEL" must not add Keele Pumping Station, "hall"
 * must not add Goldfarb Gallery). With only fuzzy hits, keeps the ones close to the best ("stacie"
 * finds Steacie, not Sobeys Stadium).
 */
function pruneNoise<T>(ranked: SearchResult<T>[]): SearchResult<T>[] {
  if (ranked.length === 0) return ranked;
  const best = ranked[0]!;
  if (best.match === 'code') {
    // An exact code is what the user meant; keep other exact/prefix names, not loose word hits.
    return ranked.filter((r) => r.score < 3);
  }
  if (best.match !== 'fuzzy') return ranked.filter((r) => r.match !== 'fuzzy');
  return ranked.filter((r) => r.score <= best.score + FUZZY_SPREAD);
}

/** Fuzzy hits worse than the best one by more than this are noise. */
const FUZZY_SPREAD = 0.12;

/**
 * One row per place name: "Pioneer Village" has three station entrance buildings and "Stong
 * Residence" two outlines; the best-ranked one stands for all of them.
 */
function dedupeByName<T>(ranked: SearchResult<T>[]): SearchResult<T>[] {
  const seen = new Set<string>();
  const out: SearchResult<T>[] = [];
  for (const r of ranked) {
    const key = normalizeText(r.item.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/**
 * Extra names people search for, by building code (kept here so the data files stay as mapped).
 * Checked against the real campus: the Bookstore is in York Lanes, the Registrar and Student
 * Financial Services are in the Bennett Centre, EECS (computer science) is in Lassonde, the pool
 * and gym are in Tait McKenzie.
 */
export const EXTRA_ALIASES: Readonly<Record<string, readonly string[]>> = {
  LAS: [
    'Computer Science',
    'EECS',
    'Electrical Engineering and Computer Science',
    'Lassonde School of Engineering',
  ],
  YL: ['Bookstore', 'York University Bookstore', 'Book Store', 'Food court'],
  BCSS: [
    'Registrar',
    "Registrar's Office",
    'Office of the University Registrar',
    'Student Financial Services',
    'Student Services',
  ],
  TM: ['Pool', 'Swimming pool', 'Gym', 'Fitness centre', 'Athletics'],
  FC: ['Founders College Residence', 'Founders Residence'],
  K: ['KN', 'Kinsmen'],
  SCL: ['Library'],
  STC: ['Student Centre 1', 'YorkU Student Centre'],
  CSQ: ['Commons'],
  SSB: ['Business school'],
};

export function buildingToSearchItem(b: Building): SearchItem<Building> {
  const extra = b.code ? (EXTRA_ALIASES[b.code.toUpperCase()] ?? []) : [];
  return {
    id: b.id,
    name: b.name,
    code: b.code,
    aliases: extra.length ? [...(b.aliases ?? []), ...extra] : b.aliases,
    type: 'building',
    data: b,
  };
}

/** Codes of the places most visitors look for first, in the order shown in the empty search box. */
export const FEATURED_CODES = ['VH', 'SCL', 'YL', 'STC', 'R', 'CLH', 'LAS', 'TM', 'BCSS', 'SSB'];
/** Station names (building names on the map) suggested after the featured buildings. */
export const FEATURED_STATIONS = ['York University', 'Pioneer Village'];

/**
 * Suggestions for the empty search box: featured buildings by code, then the subway stations
 * (one row each, preferring the outline that carries the station aliases).
 */
export function featuredPlaces<
  B extends { code: string | null; name: string; aliases?: readonly string[] },
>(buildings: readonly B[], limit = 8): B[] {
  const out: B[] = [];
  for (const code of FEATURED_CODES) {
    const b = buildings.find((x) => x.code?.toUpperCase() === code);
    if (b) out.push(b);
  }
  const stations: B[] = [];
  for (const name of FEATURED_STATIONS) {
    const same = buildings.filter((x) => x.name === name);
    const b = same.find((x) => (x.aliases ?? []).some((a) => /station|subway/i.test(a))) ?? same[0];
    if (b) stations.push(b);
  }
  // Keep the stations visible even when the list is cut short.
  const room = Math.max(0, limit - stations.length);
  return [...out.slice(0, room), ...stations].slice(0, limit);
}

/** Convenience: a search index over buildings. POIs can be added later with `index.add(...)`. */
export function createBuildingSearch(buildings: readonly Building[]): SearchIndex<Building> {
  return new SearchIndex<Building>(buildings.map(buildingToSearchItem));
}
