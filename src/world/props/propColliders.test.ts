import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../../public/data/buildings.json?raw';
import landuseRaw from '../../../public/data/landuse.json?raw';
import navgraphRaw from '../../../public/data/navgraph.json?raw';
import propsRaw from '../../../public/data/props.json?raw';
import treesRaw from '../../../public/data/trees.json?raw';
import { PLAYER_RADIUS } from '../../player/movement';
import { closestPointOnSegment, makeObstacle, pushOutOfObstacle } from '../collision';
import { RealWorld } from '../RealWorld';
import { Terrain } from '../terrain';
import { placeTrees } from '../treePlacement';
import { parseLanduse, parseNavGeometry, parseTrees, parseWorldBuildings } from '../worldData';
import { placeProps } from './placement';
import { dropBlocking, propColliders, treeCanopies, treeColliders } from './propColliders';
import { parseProps } from './propsData';

const flat = new Terrain(
  { x0: -2000, z0: -2000, spacing: 4000, width: 2, height: 2 },
  new Float32Array(4).fill(0),
);

describe('prop and tree colliders on the real campus', () => {
  const built = parseWorldBuildings(JSON.parse(buildingsRaw), flat).buildings;
  const nav = parseNavGeometry(JSON.parse(navgraphRaw));
  const landuse = parseLanduse(JSON.parse(landuseRaw));
  const props = parseProps(JSON.parse(propsRaw));
  const set = placeProps({ props, buildings: built, paths: nav.paths, landuse, terrain: flat });
  const trees = parseTrees(JSON.parse(treesRaw));
  const placed = placeTrees({
    points: trees.points,
    woods: trees.woods,
    buildings: built,
    paths: nav.paths,
    terrain: flat,
  });
  const allNew = [...propColliders({ ...set, lamp: [], shelter: [] }), ...treeColliders(placed)];
  const keep = {
    paths: nav.paths,
    points: [...nav.nodes, ...built.flatMap((b) => b.entrances)],
  };
  const newColliders = dropBlocking(allNew, keep, PLAYER_RADIUS);

  it('has a collider for every bench, rack, bin, sign and tree', () => {
    const n = set.bench.length + set.bikeRack.length + set.bin.length + set.sign.length;
    expect(allNew.length).toBe(n + placed.length);
    // Only a handful touch a walking line and are dropped.
    expect(allNew.length - newColliders.length).toBeLessThan(0.05 * allNew.length);
    expect(newColliders.every((c) => c.blocksCamera === false)).toBe(true);
    // Low props report a top above RealWorld's MIN_SOLID_HEIGHT so they are not dropped.
    const world = new RealWorld(flat, newColliders);
    const id = newColliders.find((c) => c.id.startsWith('prop:bench:'))!.id;
    const b = set.bench[Number(id.split(':')[2])]!;
    expect(world.buildingAt(b.x, b.z)).toMatch(/^prop:/);
  });

  it('no new collider blocks a walkway centreline, a navgraph node or an entrance', () => {
    const obs = newColliders.map((c) => ({ id: c.id, ob: makeObstacle(c.outline) }));
    const bad: string[] = [];
    // Navgraph nodes (spawn and route points) and entrances must be standable.
    const points = [
      ...nav.nodes.map((p, i) => ({ ...p, what: `node ${i}` })),
      ...built.flatMap((b) =>
        b.entrances.map((e) => ({ x: e.x, z: e.z, what: `entrance ${b.id}` })),
      ),
    ];
    for (const p of points) {
      for (const { id, ob } of obs) {
        if (pushOutOfObstacle(p, PLAYER_RADIUS, ob)) bad.push(`${p.what} vs ${id}`);
      }
    }
    // Walkway centrelines (sampled every metre).
    for (const path of nav.paths) {
      if (path.layer !== 0 || path.kind === 'plaza') continue;
      for (let i = 0; i + 3 < path.pts.length; i += 2) {
        const a = { x: path.pts[i]!, z: path.pts[i + 1]! };
        const b = { x: path.pts[i + 2]!, z: path.pts[i + 3]! };
        for (const { id, ob } of obs) {
          const cx = (ob.minX + ob.maxX) / 2;
          const cz = (ob.minZ + ob.maxZ) / 2;
          const c = closestPointOnSegment({ x: cx, z: cz }, a, b);
          if (pushOutOfObstacle(c, PLAYER_RADIUS, ob)) bad.push(`${path.kind} vs ${id}`);
        }
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  });

  it('builds canopy spheres above head height', () => {
    const canopies = treeCanopies(placed);
    expect(canopies.length).toBeGreaterThanOrEqual(placed.length);
    for (const c of canopies) expect(c.y - c.r).toBeGreaterThan(0.9);
  });
});
