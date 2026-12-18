import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../../public/data/buildings.json?raw';
import landuseRaw from '../../../public/data/landuse.json?raw';
import navgraphRaw from '../../../public/data/navgraph.json?raw';
import propsRaw from '../../../public/data/props.json?raw';
import treesRaw from '../../../public/data/trees.json?raw';
import { passageStrips, pointInRing } from '../../core/passage';
import { PLAYER_RADIUS } from '../../player/movement';
import {
  closestPointOnSegment,
  makeObstacle,
  pointInPolygon,
  pushOutOfObstacle,
} from '../collision';
import { RealWorld } from '../RealWorld';
import { Terrain } from '../terrain';
import { placeTrees } from '../treePlacement';
import { parseLanduse, parseNavGeometry, parseTrees, parseWorldBuildings } from '../worldData';
import { clearOfLines, NUDGE } from './clearOfLines';
import { PROP_KINDS, placeProps } from './placement';
import {
  awningColliders,
  dropBlocking,
  makeLineIndex,
  propColliders,
  propOutline,
  treeCanopies,
  treeColliders,
} from './propColliders';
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
  const placeInput = {
    props,
    buildings: built,
    paths: nav.paths,
    landuse,
    terrain: flat,
    keepPoints: nav.nodes,
  };
  const set = placeProps(placeInput);
  const unmoved = placeProps({ ...placeInput, clearLines: false });
  const trees = parseTrees(JSON.parse(treesRaw));
  const treeInput = {
    points: trees.points,
    woods: trees.woods,
    buildings: built,
    paths: nav.paths,
    terrain: flat,
  };
  const placed = placeTrees(treeInput);
  const unmovedTrees = placeTrees({ ...treeInput, clearLines: false });
  const allNew = [...propColliders(set), ...treeColliders(placed)];
  const keep = {
    paths: nav.paths,
    points: [...nav.nodes, ...built.flatMap((b) => b.entrances)],
  };
  const newColliders = dropBlocking(allNew, keep, PLAYER_RADIUS);

  it('has a collider for every prop and tree (props are moved off the walking lines, not dropped)', () => {
    const n =
      set.lamp.length +
      set.shelter.length * 2 +
      set.bench.length +
      set.bikeRack.length +
      set.bin.length +
      set.sign.length;
    expect(allNew.length).toBe(n + placed.length);
    // Every prop and trunk that stood on a walking line found a free spot nearby: none is dropped.
    expect(allNew.length - newColliders.length).toBe(0);
    expect(
      newColliders.every((c) => c.blocksCamera === false || c.id.startsWith('prop:shelterRoof')),
    ).toBe(true);
    // Low props report a top above RealWorld's MIN_SOLID_HEIGHT so they are not dropped.
    const world = new RealWorld(flat, newColliders);
    const id = newColliders.find((c) => c.id.startsWith('prop:bench:'))!.id;
    const b = set.bench[Number(id.split(':')[2])]!;
    expect(world.buildingAt(b.x, b.z)).toMatch(/^prop:/);
  });

  it('no new collider blocks a walkway centreline, a navgraph node or an entrance', () => {
    // Overhead colliders (shelter roofs) are walked under.
    const obs = newColliders
      .filter((c) => c.bottom === undefined)
      .map((c) => ({ id: c.id, ob: makeObstacle(c.outline) }));
    const bad: string[] = [];
    // Navgraph nodes (spawn and route points) and entrances must be standable.
    const points = [
      ...nav.nodes.map((p, i) => ({ ...p, what: `node ${i}` })),
      ...built.flatMap((b) =>
        b.entrances.map((e) => ({ x: e.x, z: e.z, what: `entrance ${b.id}` })),
      ),
    ];
    const r = PLAYER_RADIUS;
    const near = (minX: number, minZ: number, maxX: number, maxZ: number) =>
      obs.filter(
        ({ ob }) =>
          ob.maxX >= minX - r && ob.minX <= maxX + r && ob.maxZ >= minZ - r && ob.minZ <= maxZ + r,
      );
    for (const p of points) {
      for (const { id, ob } of near(p.x, p.z, p.x, p.z)) {
        if (pushOutOfObstacle(p, r, ob)) bad.push(`${p.what} vs ${id}`);
      }
    }
    // Walkway centrelines.
    for (const path of nav.paths) {
      for (let i = 0; i + 3 < path.pts.length; i += 2) {
        const a = { x: path.pts[i]!, z: path.pts[i + 1]! };
        const b = { x: path.pts[i + 2]!, z: path.pts[i + 3]! };
        const box = near(
          Math.min(a.x, b.x),
          Math.min(a.z, b.z),
          Math.max(a.x, b.x),
          Math.max(a.z, b.z),
        );
        for (const { id, ob } of box) {
          const cx = (ob.minX + ob.maxX) / 2;
          const cz = (ob.minZ + ob.maxZ) / 2;
          const c = closestPointOnSegment({ x: cx, z: cz }, a, b);
          if (pushOutOfObstacle(c, PLAYER_RADIUS, ob)) bad.push(`${path.kind} vs ${id}`);
        }
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  });

  it('no prop or trunk stands in an open passage (archway), even overhead ones', () => {
    // Passages are cut out of the building, so "inside a building" no longer keeps props out of them.
    const strips = built.flatMap((b) =>
      (b.passages ?? []).flatMap((p) =>
        passageStrips(p, b.outline, b.passages).map((ring) => ({
          id: `${b.id}/${p.id ?? '?'}`,
          ring,
        })),
      ),
    );
    expect(strips.length).toBeGreaterThan(0);
    const bad: string[] = [];
    for (const c of allNew) {
      for (const { id, ring } of strips) {
        const hit =
          c.outline.some((q) => pointInRing(q.x, q.z, ring)) ||
          ring.some((q) => pointInPolygon(q, c.outline));
        if (hit) bad.push(`${c.id} in ${id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('moves the props and trunks that stood on a walking line a short way, never into a building', () => {
    const moved: Record<string, number> = {};
    let maxShift = 0;
    const bad: string[] = [];
    const inBuilding = (v: { x: number; z: number }) =>
      built.some((b) => pointInPolygon(v, b.outline));
    for (const k of PROP_KINDS) {
      expect(set[k].length).toBe(unmoved[k].length);
      set[k].forEach((p, i) => {
        const o = unmoved[k][i]!;
        const d = Math.hypot(p.x - o.x, p.z - o.z);
        if (d === 0) return;
        moved[k] = (moved[k] ?? 0) + 1;
        maxShift = Math.max(maxShift, d);
        expect(p.yaw).toBe(o.yaw);
        for (const v of [p, ...propOutline(k, p)]) if (inBuilding(v)) bad.push(`${k} ${i}`);
      });
    }
    let treesMoved = 0;
    placed.forEach((t, i) => {
      const o = unmovedTrees[i]!;
      const d = Math.hypot(t.x - o.x, t.z - o.z);
      if (d === 0) return;
      treesMoved++;
      maxShift = Math.max(maxShift, d);
      if (inBuilding(t)) bad.push(`tree ${i}`);
    });
    expect(bad).toEqual([]);
    console.log('moved off walking lines', { ...moved, tree: treesMoved }, 'max shift', maxShift);
    // The PR #43 audit: 50 props and 11 trunks stood on a line (34 of them newly after #43).
    expect(Object.values(moved).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(40);
    expect(treesMoved).toBeGreaterThanOrEqual(8);
    expect(maxShift).toBeLessThanOrEqual(NUDGE.maxShift + 1e-9);
  });

  it('keeps the Vari Hall bike racks solid', () => {
    // A row of mapped racks on the plaza west of Vari Hall stood on the plaza crossings.
    const world = new RealWorld(flat, newColliders);
    for (const [x, z] of [
      [-114.3, 10.6],
      [-113.0, 15.1],
      [-108.8, 27.0],
      [-95.8, 68.3],
      [-94.6, 73.0],
    ] as const) {
      const r = set.bikeRack.find((p) => Math.hypot(p.x - x, p.z - z) < NUDGE.maxShift + 0.1);
      expect(r, `rack near ${x},${z}`).toBeDefined();
      expect(world.buildingAt(r!.x, r!.z)).toMatch(/^prop:bikeRack:/);
    }
  });

  it('builds canopy spheres above head height', () => {
    const canopies = treeCanopies(placed);
    expect(canopies.length).toBeGreaterThanOrEqual(placed.length);
    for (const c of canopies) expect(c.y - c.r).toBeGreaterThan(0.9);
  });
});

describe('clearOfLines', () => {
  const lines = makeLineIndex(
    { paths: [{ kind: 'footway', layer: 0, pts: [-10, 0, 10, 0] }], points: [] },
    PLAYER_RADIUS,
  );
  const post = (x: number, z: number) => [
    { x: x - 0.2, z: z - 0.2 },
    { x: x + 0.2, z: z - 0.2 },
    { x: x + 0.2, z: z + 0.2 },
    { x: x - 0.2, z: z + 0.2 },
  ];
  it('keeps a post that blocks nothing where it is', () => {
    expect(clearOfLines(0, 2, post, lines, () => true)).toEqual({ x: 0, z: 2 });
  });
  it('moves a post on the line the shortest way off it', () => {
    const p = clearOfLines(0, 0.1, post, lines, () => true)!;
    expect(lines.blocks(post(p.x, p.z))).toBe(false);
    expect(Math.hypot(p.x, p.z - 0.1)).toBeLessThanOrEqual(0.2 + 0.45 + 0.2 + 0.2);
    // Deterministic.
    expect(clearOfLines(0, 0.1, post, lines, () => true)).toEqual(p);
  });
  it('respects the spot test and gives up when nothing is free', () => {
    const p = clearOfLines(0, 0, post, lines, (_x, z) => z < 0)!;
    expect(p.z).toBeLessThan(0);
    expect(clearOfLines(0, 0, post, lines, () => false)).toBeNull();
  });
});

describe('door awnings', () => {
  it('stop the camera but not the player', () => {
    const door = { x: 0, y: 0, z: 0, yaw: 0, scale: 1, awning: true };
    const solids = awningColliders([door, { ...door, x: 50, awning: false }]);
    expect(solids).toHaveLength(1);
    const world = new RealWorld(flat, solids);
    // Walking under it (out from the door) is free.
    expect(world.buildingAt(0, 0.8)).toBeNull();
    const p = world.resolveCollision({ x: 0, z: 3 }, { x: 0, z: 0.5 }, PLAYER_RADIUS);
    expect(p.z).toBeCloseTo(0.5, 6);
    // A camera looking down past it at a player under it is blocked.
    expect(world.cameraObstruction({ x: 0, y: 1.5, z: 0.8 }, { x: 0, y: 6, z: 3 })).not.toBeNull();
  });
});
