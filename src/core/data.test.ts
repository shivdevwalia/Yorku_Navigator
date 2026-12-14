import { describe, expect, it } from 'vitest';
import { DataFormatError, outlineCentroid, parseBuildings, parseNavGraph } from './data';
import { fixtureBuildingsJson, fixtureNavGraphJson } from './test-fixtures';
import { latLonToLocal } from './geo';

describe('parseNavGraph', () => {
  it('parses the documented format', () => {
    const { data, warnings } = parseNavGraph(fixtureNavGraphJson);
    expect(warnings).toEqual([]);
    expect(data.nodes).toHaveLength(8);
    expect(data.edges).toHaveLength(9);
    expect(data.nodes[0]).toEqual({ id: 'A', x: 0, z: 0, y: 10 });
  });

  it('accepts numeric ids, alternate key names, kind synonyms and missing optional fields', () => {
    const { data, warnings } = parseNavGraph({
      nodes: [
        { id: 1, x: 0, z: 0 },
        { id: 2, x: 30, z: 40 },
        { id: 3, lat: 43.7735, lon: -79.5019 },
      ],
      edges: [
        { from: 1, to: 2, kind: 'Stairs' },
        { a: 2, b: 3, length: 1, kind: 'FOOTWAY' }, // length shorter than straight line -> clamped
        { a: 1, b: 3, step_free: 'no' },
      ],
    });
    expect(warnings).toEqual([]);
    expect(data.nodes.map((n) => n.id)).toEqual(['1', '2', '3']);
    expect(data.nodes[0]!.y).toBeUndefined();
    expect(data.nodes[2]).toMatchObject(latLonToLocal(43.7735, -79.5019));
    expect(data.edges[0]).toEqual({ a: '1', b: '2', length: 50, kind: 'steps', stepFree: false });
    expect(data.edges[1]!.kind).toBe('footway');
    expect(data.edges[1]!.length).toBeCloseTo(50, 3);
    expect(data.edges[2]!.stepFree).toBe(false);
  });

  it('drops bad records with warnings instead of throwing', () => {
    const { data, warnings } = parseNavGraph({
      nodes: [
        { id: 'a', x: 0, z: 0 },
        { id: 'a', x: 1, z: 1 },
        { id: 'b' },
        'junk',
        { id: 'c', x: 5, z: 0 },
      ],
      edges: [{ a: 'a', b: 'zzz' }, { a: 'a', b: 'a' }, { a: 'a' }, null, { a: 'a', b: 'c' }],
    });
    expect(data.nodes.map((n) => n.id)).toEqual(['a', 'c']);
    expect(data.edges).toHaveLength(1);
    expect(warnings.length).toBe(7);
  });

  it('throws DataFormatError for unusable documents', () => {
    expect(() => parseNavGraph(null)).toThrow(DataFormatError);
    expect(() => parseNavGraph({ nodes: [] })).toThrow(DataFormatError);
    expect(() => parseNavGraph({ edges: [] })).toThrow(DataFormatError);
  });
});

describe('parseBuildings', () => {
  it('accepts a bare array and { buildings: [...] }', () => {
    const a = parseBuildings(fixtureBuildingsJson);
    const b = parseBuildings({ buildings: fixtureBuildingsJson });
    expect(a.warnings).toEqual([]);
    expect(a.data).toEqual(b.data);
    expect(a.data).toHaveLength(3);
  });

  it('normalizes centroid (tuple or object), codes, aliases and points', () => {
    const { data } = parseBuildings(fixtureBuildingsJson);
    expect(data[0]!.centroid).toEqual({ x: 100, z: 140 });
    expect(data[1]!.centroid).toEqual({ x: 210, z: 130 });
    expect(data[0]!.entrances[0]).toEqual({ x: 100, z: 118, type: 'main' });
    expect(data[0]!.outline[0]).toEqual([80, 120]);
  });

  it('repairs missing optional fields', () => {
    const { data, warnings } = parseBuildings([
      {
        id: 7,
        name: ' Test Hall ',
        code: ' th ',
        aliases: 'Testy; Hally|Testy',
        outline: [
          [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
          ],
        ], // ring-of-rings
        entrances: [{ x: 5, z: 0, synthetic: true }, { x: 'nope' }],
        height: '12.5',
      },
      { id: 'x' }, // no geometry at all
      { name: 'Only Name', entrances: [{ x: 1, z: 2 }] },
    ]);
    expect(data).toHaveLength(2);
    const t = data[0]!;
    expect(t).toMatchObject({
      id: '7',
      name: 'Test Hall',
      code: 'TH',
      height: 12.5,
      levels: null,
      buildingType: 'yes',
    });
    expect(t.aliases).toEqual(['Testy', 'Hally']);
    expect(t.outline).toHaveLength(4);
    expect(t.entrances).toEqual([{ x: 5, z: 0, type: 'yes', synthetic: true }]);
    expect(t.centroid).toEqual({ x: 5, z: 5 });
    expect(data[1]!.id).toBe('Only Name');
    expect(data[1]!.centroid).toEqual({ x: 1, z: 2 });
    expect(warnings).toHaveLength(1);
  });

  it('throws on a non-array document and drops duplicate ids', () => {
    expect(() => parseBuildings({ foo: 1 })).toThrow(DataFormatError);
    const { data, warnings } = parseBuildings([
      { id: 'a', name: 'A', centroid: [0, 0] },
      { id: 'a', name: 'A2', centroid: [1, 1] },
    ]);
    expect(data).toHaveLength(1);
    expect(warnings).toHaveLength(1);
  });
});

describe('outlineCentroid', () => {
  it('is the polygon centroid, with fallbacks', () => {
    expect(
      outlineCentroid([
        [0, 0],
        [4, 0],
        [4, 2],
        [0, 2],
      ]),
    ).toEqual({ x: 2, z: 1 });
    expect(
      outlineCentroid([
        [0, 0],
        [2, 2],
        [4, 4],
      ]),
    ).toEqual({ x: 2, z: 2 }); // degenerate -> mean
    expect(outlineCentroid([])).toBeUndefined();
  });
});
