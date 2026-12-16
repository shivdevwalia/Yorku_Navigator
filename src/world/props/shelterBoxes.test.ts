import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../../public/data/buildings.json?raw';
import landuseRaw from '../../../public/data/landuse.json?raw';
import navgraphRaw from '../../../public/data/navgraph.json?raw';
import propsRaw from '../../../public/data/props.json?raw';
import { Terrain } from '../terrain';
import { parseLanduse, parseNavGeometry, parseWorldBuildings } from '../worldData';
import { placeProps } from './placement';
import { propColliders } from './propColliders';
import { parseProps } from './propsData';
import {
  MAX_SHELTER_RUN,
  SHELTER_UNIT,
  isShelterBox,
  shelterRunOffsets,
  withoutShelterBoxes,
} from './shelterBoxes';

const flat = new Terrain(
  { x0: -2000, z0: -2000, spacing: 4000, width: 2, height: 2 },
  new Float32Array(4).fill(0),
);

describe('shelterRunOffsets', () => {
  it('one prop for a small shelter, centred', () => {
    expect(shelterRunOffsets(2)).toEqual([0]);
    expect(shelterRunOffsets(SHELTER_UNIT)).toEqual([0]);
  });
  it('a symmetric run for a long shelter, capped', () => {
    const o = shelterRunOffsets(15);
    expect(o.length).toBe(4);
    expect(o[0]! + o[o.length - 1]!).toBeCloseTo(0);
    expect(shelterRunOffsets(500).length).toBe(MAX_SHELTER_RUN);
  });
});

describe('shelter boxes on the real campus', () => {
  const built = parseWorldBuildings(JSON.parse(buildingsRaw), flat).buildings;
  const nav = parseNavGeometry(JSON.parse(navgraphRaw));
  const landuse = parseLanduse(JSON.parse(landuseRaw));
  const props = parseProps(JSON.parse(propsRaw));
  const set = placeProps({ props, buildings: built, paths: nav.paths, landuse, terrain: flat });

  it('empties exactly the shelter boxes and keeps indices', () => {
    const stripped = withoutShelterBoxes(built);
    expect(stripped.length).toBe(built.length);
    built.forEach((b, i) => {
      const s = stripped[i]!;
      expect(s.id).toBe(b.id);
      if (isShelterBox(b)) {
        expect(s.outline).toEqual([]);
        expect(s.height).toBe(0);
      } else {
        expect(s).toBe(b);
      }
    });
    expect(built.filter(isShelterBox).length).toBeGreaterThan(5);
  });

  it('puts a shelter prop at every mapped shelter and each blocks via its back wall', () => {
    for (const s of props.shelters) {
      const near = set.shelter.filter(
        (p) => p.mapped && Math.hypot(p.x - s.x, p.z - s.z) <= s.length / 2 + 1,
      );
      expect(near.length, `shelter at ${s.x},${s.z}`).toBeGreaterThanOrEqual(1);
    }
    const solids = propColliders(set).filter((c) => c.id.startsWith('prop:shelter:'));
    expect(solids.length).toBe(set.shelter.length);
  });
});
