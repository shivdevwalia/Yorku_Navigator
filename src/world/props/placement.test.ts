import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../../public/data/buildings.json?raw';
import landuseRaw from '../../../public/data/landuse.json?raw';
import navgraphRaw from '../../../public/data/navgraph.json?raw';
import propsRaw from '../../../public/data/props.json?raw';
import { closestPointOnSegment, pointInPolygon } from '../collision';
import { pathHalfWidth } from '../groundLayers';
import { Terrain } from '../terrain';
import { parseLanduse, parseNavGeometry, parseWorldBuildings } from '../worldData';
import type { NavPath } from '../worldData';
import { PLACEMENT, placeProps, PROP_KINDS, propTotal, yawAlong, yawFacing } from './placement';
import type { PlaceBuilding, PropKind, PropSet } from './placement';
import { EMPTY_PROPS, parseProps } from './propsData';
import type { PropsData } from './propsData';

const flat = new Terrain(
  { x0: -2000, z0: -2000, spacing: 4000, width: 2, height: 2 },
  new Float32Array(4).fill(0),
);

/** A long east-west footway at z = 0 and a named building north of it. */
function syntheticWorld() {
  const paths: NavPath[] = [{ kind: 'footway', layer: 0, pts: [-200, 0, 200, 0] }];
  const buildings: PlaceBuilding[] = [
    {
      id: 'w1',
      named: true,
      area: 40 * 20,
      outline: [
        { x: -20, z: -30 },
        { x: 20, z: -30 },
        { x: 20, z: -10 },
        { x: -20, z: -10 },
      ],
      entrances: [{ x: 0, z: -10, type: 'main' }],
    },
  ];
  return { paths, buildings };
}

describe('placement on a synthetic walkway', () => {
  const { paths, buildings } = syntheticWorld();
  const run = () =>
    placeProps({ props: EMPTY_PROPS, buildings, paths, landuse: [], terrain: flat });

  it('is deterministic', () => {
    expect(run()).toEqual(run());
  });

  it('places lamps about every 28 m, on the side of the walkway, never on it', () => {
    const set = run();
    const lamps = set.lamp;
    expect(lamps.length).toBeGreaterThan(2);
    const hw = pathHalfWidth('footway');
    for (const l of lamps) {
      expect(Math.abs(l.z)).toBeGreaterThan(hw + 0.5);
      expect(Math.abs(l.z)).toBeLessThan(hw + 1.5);
    }
    // Spacing: no two lamps closer than the minimum gap, and neighbours are not far apart.
    const xs = lamps.map((l) => l.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++)
      expect(xs[i]! - xs[i - 1]!).toBeLessThan(PLACEMENT.lampSpacing * 2.2);
    for (let i = 0; i < lamps.length; i++)
      for (let j = i + 1; j < lamps.length; j++)
        expect(
          Math.hypot(lamps[i]!.x - lamps[j]!.x, lamps[i]!.z - lamps[j]!.z),
        ).toBeGreaterThanOrEqual(PLACEMENT.lampMinGap);
  });

  it('keeps props out of the building and away from the entrance', () => {
    const set = run();
    for (const k of PROP_KINDS) {
      for (const p of set[k]) {
        expect(pointInPolygon(p, buildings[0]!.outline)).toBe(false);
        expect(Math.hypot(p.x - 0, p.z - -10)).toBeGreaterThanOrEqual(PLACEMENT.entranceClearance);
      }
    }
  });

  it('lamp arms face the walkway', () => {
    for (const l of run().lamp) {
      // Local +z points at (sin yaw, cos yaw): it must head towards z = 0.
      expect(Math.cos(l.yaw) * Math.sign(-l.z)).toBeGreaterThan(0.9);
    }
  });

  it('only places procedural props near named buildings', () => {
    const far = placeProps({
      props: EMPTY_PROPS,
      buildings: [{ ...buildings[0]!, named: false }],
      paths,
      landuse: [],
      terrain: flat,
    });
    expect(propTotal(far)).toBe(0);
  });
});

describe('mapped props', () => {
  const { paths, buildings } = syntheticWorld();
  const props: PropsData = {
    ...EMPTY_PROPS,
    lamps: [
      { x: 50, z: 3 },
      { x: 0, z: -20 }, // inside the building: dropped
    ],
    benches: [{ x: 60, z: -3, axis: 0 }],
    busStops: [{ x: 100, z: 12, shelter: true, covered: false, bench: true, bin: true }],
    subwayEntrances: [{ x: 20, z: -20 }],
  };
  const set = placeProps({ props, buildings, paths, landuse: [], terrain: flat });

  it('keeps mapped props, drops those inside buildings', () => {
    expect(set.lamp.some((l) => l.mapped && l.x === 50 && l.z === 3)).toBe(true);
    expect(set.lamp.some((l) => l.mapped && l.z === -20)).toBe(false);
  });

  it('turns a mapped bench along its axis, facing the walkway', () => {
    const b = set.bench.find((p) => p.mapped && p.x === 60)!;
    // Long axis east-west: local +z (facing) must point north-south, towards z = 0 (south of the bench).
    expect(Math.cos(b.yaw)).toBeGreaterThan(0.99);
  });

  it('adds a shelter and a sign at a sheltered bus stop', () => {
    expect(set.shelter.length).toBe(1);
    expect(set.sign.length).toBeGreaterThanOrEqual(2); // bus sign + subway pylon
    expect(set.sign.some((s) => s.scale > 1.5)).toBe(true);
  });

  it('yaw helpers', () => {
    expect(yawFacing(0, 1)).toBeCloseTo(0);
    expect(yawFacing(1, 0)).toBeCloseTo(Math.PI / 2);
    expect(yawAlong(1, 0)).toBeCloseTo(0);
  });
});

describe('placement on the real campus', () => {
  const terrain = flat;
  const built = parseWorldBuildings(JSON.parse(buildingsRaw), terrain).buildings;
  const nav = parseNavGeometry(JSON.parse(navgraphRaw));
  const landuse = parseLanduse(JSON.parse(landuseRaw));
  const props = parseProps(JSON.parse(propsRaw));
  const input = { props, buildings: built, paths: nav.paths, landuse, terrain };
  const set: PropSet = placeProps(input);

  it('reports counts', () => {
    const counts = Object.fromEntries(
      PROP_KINDS.map((k) => [
        k,
        `${set[k].length} (${set[k].filter((p) => p.mapped).length} mapped)`,
      ]),
    );
    console.log('props on the real campus', counts);
    expect(propTotal(set)).toBeGreaterThan(300);
  });

  it('is deterministic', () => {
    expect(placeProps(input)).toEqual(set);
  });

  it('puts no procedural prop inside a building or on a walkway centreline', () => {
    const byKind: Record<string, number> = {};
    for (const k of PROP_KINDS) {
      for (const p of set[k]) {
        if (p.mapped) continue;
        for (const b of built) {
          if (pointInPolygon(p, b.outline))
            byKind[`${k} in ${b.id}`] = (byKind[`${k} in ${b.id}`] ?? 0) + 1;
        }
        for (const path of nav.paths) {
          if (path.layer !== 0 || path.kind === 'plaza') continue;
          const hw = pathHalfWidth(path.kind);
          for (let i = 0; i + 3 < path.pts.length; i += 2) {
            const c = closestPointOnSegment(
              p,
              { x: path.pts[i]!, z: path.pts[i + 1]! },
              { x: path.pts[i + 2]!, z: path.pts[i + 3]! },
            );
            if (Math.hypot(p.x - c.x, p.z - c.z) < hw)
              byKind[`${k} on ${path.kind}`] = (byKind[`${k} on ${path.kind}`] ?? 0) + 1;
          }
        }
      }
    }
    expect(byKind).toEqual({});
  });

  it('keeps procedural lamps apart', () => {
    const lamps = set.lamp;
    const cell = new Map<string, typeof lamps>();
    const key = (x: number, z: number) => `${Math.floor(x / 20)},${Math.floor(z / 20)}`;
    for (const l of lamps) {
      const k = key(l.x, l.z);
      cell.set(k, [...(cell.get(k) ?? []), l]);
    }
    for (const l of lamps) {
      if (l.mapped) continue;
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++)
          for (const o of cell.get(key(l.x + dx * 20, l.z + dz * 20)) ?? []) {
            if (o === l) continue;
            expect(Math.hypot(l.x - o.x, l.z - o.z)).toBeGreaterThanOrEqual(
              PLACEMENT.lampMinGap - 1e-6,
            );
          }
    }
  });

  it('stays within a prop budget', () => {
    const k: PropKind[] = ['lamp'];
    expect(set[k[0]!].length).toBeLessThan(2500);
  });
});
