import buildingsRaw from '../../public/data/buildings.json?raw';
import poisRaw from '../../public/data/pois.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { Terrain } from '../world/terrain';
import { parseWorldBuildings } from '../world/worldData';
import type { WorldBuilding } from '../world/worldData';
import { buildingPlace, matchStation, resolveStartQuery, stationsFromPois } from './startPoint';

let buildings: WorldBuilding[];
const stations = stationsFromPois(JSON.parse(poisRaw));

beforeAll(() => {
  const terrain = new Terrain(
    { x0: -3000, z0: -3000, spacing: 100, width: 61, height: 61 },
    new Float32Array(61 * 61),
  );
  buildings = parseWorldBuildings(JSON.parse(buildingsRaw), terrain).buildings;
});

describe('stationsFromPois', () => {
  it('finds both subway stations with their surface entrances, York University first', () => {
    expect(stations.map((s) => s.name)).toEqual([
      'York University subway station',
      'Pioneer Village subway station',
    ]);
    expect(stations[0]!.points).toHaveLength(2);
    expect(stations[1]!.points.length).toBeGreaterThanOrEqual(3);
    expect(stations[0]!.ref).toBe('york-university-station');
  });

  it('falls back to the station point when there are no entrances', () => {
    const out = stationsFromPois({
      pois: [{ id: 'n1', kind: 'subway_station', name: 'Somewhere', x: 5, z: 6 }],
    });
    expect(out[0]!.points).toEqual([{ x: 5, z: 6 }]);
  });

  it('tolerates junk', () => {
    expect(stationsFromPois(null)).toEqual([]);
    expect(stationsFromPois({ pois: [null, 3, { kind: 'subway_station' }] })).toEqual([]);
  });
});

describe('matchStation', () => {
  it.each([
    ['York University station', 'York University'],
    ['york u station', 'York University'],
    ['York University', 'York University'],
    ['Pioneer Village', 'Pioneer Village'],
    ['pioneer village subway station', 'Pioneer Village'],
  ])('%s', (q, name) => {
    expect(matchStation(q, stations)?.name).toContain(name);
  });
  it('does not take a building name', () => {
    expect(matchStation('Vari Hall', stations)).toBeNull();
  });
});

describe('resolveStartQuery', () => {
  it('takes codes, names and aliases', () => {
    expect(resolveStartQuery('VH', buildings, stations)?.name).toBe('Vari Hall');
    expect(resolveStartQuery('scott library', buildings, stations)?.name).toBe('Scott Library');
    expect(resolveStartQuery('Osgoode', buildings, stations)?.name).toMatch(/Kaneff/);
    expect(resolveStartQuery('student centre', buildings, stations)?.name).toBe(
      'First Student Centre',
    );
    expect(resolveStartQuery('lasonde', buildings, stations)?.name).toBe('Lassonde Building');
  });
  it('takes stations and ids, and nothing else', () => {
    expect(resolveStartQuery('Subway', buildings, stations)).not.toBeNull();
    expect(resolveStartQuery('york university station', buildings, stations)?.kind).toBe('station');
    expect(resolveStartQuery('w29003851', buildings, stations)?.name).toBe('Scott Library');
    expect(resolveStartQuery('zzzzqqq', buildings, stations)).toBeNull();
    expect(resolveStartQuery('  ', buildings, stations)).toBeNull();
  });
});

describe('buildingPlace', () => {
  it('prefers real entrances reachable from outside and uses the code as the URL ref', () => {
    const vh = buildings.find((b) => b.code === 'VH')!;
    const place = buildingPlace(vh);
    expect(place.ref).toBe('VH');
    // Connecting doors inside a neighbour's walls (no navgraph node) are not start points.
    const outside = vh.entrances.filter((e) => !e.synthetic && e.node !== undefined);
    expect(outside.length).toBeGreaterThan(0);
    expect(place.points.length).toBe(outside.length);
  });
});
