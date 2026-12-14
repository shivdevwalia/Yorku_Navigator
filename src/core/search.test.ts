import { describe, expect, it } from 'vitest';
import { parseBuildings } from './data';
import { createBuildingSearch, normalizeText, SearchIndex, type SearchItem } from './search';
import { fixtureBuildingsJson } from './test-fixtures';

const extra = [
  { id: 'vanier', name: 'Vanier College', code: 'VC', aliases: ['Vanier'], centroid: [0, 0] },
  { id: 'vari-annex', name: 'Vari Annex Storage', code: null, aliases: [], centroid: [1, 1] },
  {
    id: 'bronfman',
    name: 'Schulich School of Business (Seymour Schulich Building)',
    code: 'SSB',
    aliases: ['Bronfman', 'Business'],
    centroid: [2, 2],
  },
  { id: 'clh', name: 'Curtis Lecture Halls', code: 'CLH', aliases: ['Curtis'], centroid: [3, 3] },
  { id: 'stong', name: 'Stong College', code: 'SC', aliases: [], centroid: [4, 4] },
  {
    id: 'steacie',
    name: 'Steacie Science and Engineering Library',
    code: 'SCL',
    aliases: ['Steacie'],
    centroid: [5, 5],
  },
];
const buildings = parseBuildings([...fixtureBuildingsJson, ...extra]).data;
const index = createBuildingSearch(buildings);
const top = (q: string) => index.search(q)[0]?.item.id;
const ids = (q: string) => index.search(q).map((r) => r.item.id);

describe('normalizeText', () => {
  it('lower-cases, strips accents and punctuation', () => {
    expect(normalizeText("  École  d'Été & Co. ")).toBe('ecole d ete and co');
  });
});

describe('building search', () => {
  it('ranks exact code matches first, case-insensitively', () => {
    expect(top('VH')).toBe('vari-hall');
    expect(top('vh')).toBe('vari-hall');
    expect(top('V H')).toBe('vari-hall');
    expect(top('LAS')).toBe('lassonde');
    expect(top('las')).toBe('lassonde');
    expect(top('CLH')).toBe('clh');
    expect(index.search('VH')[0]!.match).toBe('code');
  });

  it('code beats a name that merely starts with the same letters', () => {
    expect(ids('SC')[0]).toBe('stong'); // code SC, even though "Scott Library" / "Schulich" start with "sc"
  });

  it('finds by name, partial name, alias', () => {
    expect(top('lassonde')).toBe('lassonde');
    expect(top('Lassonde Building')).toBe('lassonde');
    expect(top('scott lib')).toBe('scott-library');
    expect(top('scott library')).toBe('scott-library');
    expect(top('main library')).toBe('scott-library');
    expect(top('engineering')).toBe('lassonde'); // exact alias beats "Steacie Science and Engineering Library"
    expect(ids('engineering')).toContain('steacie');
    expect(top('vari')).toBe('vari-hall'); // exact alias before "Vari Annex Storage"
    expect(top('curtis')).toBe('clh');
    expect(top('bronfman')).toBe('bronfman');
  });

  it('tolerates typos', () => {
    expect(top('lasonde')).toBe('lassonde');
    expect(top('vari hal')).toBe('vari-hall');
    expect(top('varri hall')).toBe('vari-hall');
    expect(top('scot library')).toBe('scott-library');
    expect(top('scott libary')).toBe('scott-library');
    expect(top('Lassond building')).toBe('lassonde');
    expect(index.search('lasonde')[0]!.match).toBe('fuzzy');
  });

  it('returns nothing for empty or unrelated queries', () => {
    expect(index.search('')).toEqual([]);
    expect(index.search('   ')).toEqual([]);
    expect(index.search('???')).toEqual([]);
    expect(index.search('zzzzqqq')).toEqual([]);
  });

  it('respects limit, and one-character queries do not blow up', () => {
    expect(index.search('v', { limit: 2 })).toHaveLength(2);
    expect(index.search('s').length).toBeGreaterThan(0);
  });

  it('returns the original building as data', () => {
    expect(index.search('VH')[0]!.item.data).toBe(buildings[0]);
  });
});

describe('generic items (POIs)', () => {
  it('can add POIs later, filter by type, and replace by id', () => {
    const idx = new SearchIndex<unknown>();
    idx.add(
      createBuildingSearch(buildings)
        .search('VH')
        .map((r) => r.item),
    );
    expect(idx.size).toBe(1);
    const poi: SearchItem = {
      id: 'poi-subway',
      name: 'York University Subway Station',
      code: 'YUS',
      aliases: ['TTC', 'Subway'],
      type: 'poi',
    };
    idx.add([poi, { id: 'poi-bus', name: 'Bus Terminal', aliases: ['Bus Loop'], type: 'poi' }]);
    expect(idx.search('subway')[0]!.item.id).toBe('poi-subway');
    expect(idx.search('yus')[0]!.match).toBe('code');
    expect(idx.search('bus loop')[0]!.item.id).toBe('poi-bus');
    expect(idx.search('subway', { types: ['building'] })).toEqual([]);
    expect(idx.search('vh', { types: ['building'] })).toHaveLength(1);
    idx.add([{ ...poi, name: 'Subway Platform' }]);
    expect(idx.size).toBe(3);
    expect(idx.search('platform')[0]!.item.name).toBe('Subway Platform');
  });
});
