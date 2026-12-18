import buildingsRaw from '../../public/data/buildings.json?raw';
import poisRaw from '../../public/data/pois.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { Terrain } from '../world/terrain';
import { parseWorldBuildings } from '../world/worldData';
import type { WorldBuilding } from '../world/worldData';
import { resolveBuildingCode } from '../route/classResolve';
import type { NavContext } from '../route/navContext';
import { SearchIndex, buildingToSearchItem } from './search';
import type { Building } from './data';
import {
  createVenueSearch,
  noMatchHint,
  searchPlaces,
  suggestionRows,
  venuesFromPois,
} from './places';
import type { PlaceRow, Venue } from './places';

let named: WorldBuilding[];
let ctx: NavContext;
let venues: SearchIndex<Venue<WorldBuilding>>;

beforeAll(() => {
  const terrain = new Terrain(
    { x0: -5000, z0: -5000, spacing: 5000, width: 3, height: 3 },
    new Float32Array(9),
  );
  const all = parseWorldBuildings(JSON.parse(buildingsRaw) as unknown, terrain).buildings;
  named = all.filter((b) => b.named);
  const search = new SearchIndex<WorldBuilding>(
    named.map((b) => ({
      ...buildingToSearchItem({ ...b, aliases: b.aliases ?? [] } as unknown as Building),
      data: b,
    })),
  );
  ctx = { buildings: all, search } as unknown as NavContext;
  venues = createVenueSearch(venuesFromPois(JSON.parse(poisRaw) as unknown, named));
});

const rows = (q: string): PlaceRow<WorldBuilding>[] =>
  searchPlaces({
    query: q,
    buildings: ctx.search,
    venues,
    resolveCode: (c) => resolveBuildingCode(ctx, c),
  });
const titles = (q: string) => rows(q).map((r) => r.title);

describe('room search (NAV-04)', () => {
  it.each([
    ['CLH 110', 'CLH 110', 'Curtis Lecture Halls · Floor ~1', '110'],
    ['CLH110', 'CLH 110', 'Curtis Lecture Halls · Floor ~1', '110'],
    ['clh 110a', 'CLH 110A', 'Curtis Lecture Halls · Floor ~1', '110A'],
    ['R S137', 'R S137', 'Ross Building · Floor ~1', 'S137'],
    ['VH A', 'VH A', 'Vari Hall', 'A'],
    ['DB 0016', 'DB 0016', 'Victor Phillip Dahdaleh Building · Lower level', '0016'],
    ['LAS 1002', 'LAS 1002', 'Lassonde Building · Floor ~1', '1002'],
    ['ACE 102', 'ACE 102', 'Accolade East · Floor ~1', '102'],
    ['TEL 0001', 'DB 0001', 'Victor Phillip Dahdaleh Building · Lower level', '0001'],
  ])('%s is the top suggestion', (q, title, detail, room) => {
    const top = rows(q)[0]!;
    expect(top.kind).toBe('room');
    expect(top.title).toBe(title);
    expect(top.detail).toBe(detail);
    expect(top.room).toBe(room);
  });

  it('flags an implausible room gently', () => {
    expect(rows('CLH 9999')[0]!.detail).toMatch(/check the room number/i);
  });

  it('does not turn a half-typed name into a room', () => {
    expect(rows('Vari H').every((r) => r.kind !== 'room')).toBe(true);
    expect(titles('Vari H')[0]).toBe('Vari Hall');
    expect(rows('Ross N').every((r) => r.kind !== 'room')).toBe(true);
  });

  it('hints at the building code for a bare room number', () => {
    expect(noMatchHint('110')).toMatch(/CLH 110/);
    expect(noMatchHint('Scott')).toBeNull();
  });
});

describe('search recall and ranking (NAV-07)', () => {
  it.each([
    ['Computer Science', 'Lassonde Building'],
    ['Bookstore', 'York Lanes'],
    ['Registrar', 'Bennett Centre for Student Services'],
    ['Founders College Residence', 'Founders College'],
    ['KN', 'Kinsmen'],
    ['Pool', 'Tait McKenzie Centre'],
    ['STC', 'First Student Centre'],
    ['TEL', 'Victor Phillip Dahdaleh Building'],
    ['LAS', 'Lassonde Building'],
    ['stacie', 'Steacie Science & Engineering Library'],
    ['scot libary', 'Scott Library'],
    ['vari hal', 'Vari Hall'],
  ])('%s -> %s', (q, name) => {
    expect(titles(q)[0]).toBe(name);
  });

  it('finds venues inside buildings', () => {
    for (const q of ['Starbucks', 'Tim Hortons']) {
      const r = rows(q);
      expect(r.length).toBeGreaterThan(0);
      expect(r[0]!.kind).toBe('venue');
      expect(r[0]!.title).toBe(q);
      expect(r[0]!.detail).toMatch(/^in /);
    }
  });

  it('has no fuzzy noise after an exact code', () => {
    expect(titles('STC')).toEqual(['First Student Centre']);
    expect(titles('TEL')).toEqual(['Victor Phillip Dahdaleh Building']);
    expect(titles('LAS')).toEqual(['Lassonde Building']);
    expect(titles('hall')).not.toContain('The Joan and Martin Goldfarb Gallery of York University');
    expect(titles('stacie')).toEqual(['Steacie Science & Engineering Library']);
  });

  it('shows one row per place name', () => {
    for (const q of ['Pioneer Village', 'York University', 'Stong Residence']) {
      const t = titles(q);
      expect(t.filter((x) => x === q)).toHaveLength(1);
    }
  });
});

describe('empty-box suggestions (NAV-08)', () => {
  it('lists useful places and the stations', () => {
    const t = suggestionRows(named).map((r) => r.title);
    expect(t.slice(0, 3)).toEqual(['Vari Hall', 'Scott Library', 'York Lanes']);
    expect(t).toContain('First Student Centre');
    expect(t).toContain('Ross Building');
    expect(t).toContain('York University');
    expect(t).toContain('Pioneer Village');
    expect(t).not.toContain('Sobeys Stadium');
    expect(t).toHaveLength(8);
  });
});
