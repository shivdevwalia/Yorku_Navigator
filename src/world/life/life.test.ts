import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../hash';
import { birdPose, makeFlock } from './birds';
import type { BirdPose } from './birds';
import { advanceWalker, buildLifeGraph, pointAtDistance, sampleWalker } from './lifeGraph';
import {
  applyDensityWeights,
  densityAt,
  findHotspots,
  pedestrianCount,
  pickFlockSites,
  pickSpawns,
} from './spawn';
import { createVehicle, placeVehicle, stepVehicle } from './vehicles';
import { avoidPlayer, AVOID_RADIUS } from './avoid';
import type { Avoid } from './avoid';
import { buildStops, nextStop, STOP_DWELL_MAX, STOP_DWELL_MIN } from './stops';

// A "T": nodes 0 —— 1 —— 2 along x, and 1 → 3 going south (z), plus a road edge 2 → 4.
const RAW = {
  nodes: [
    { id: 0, x: 0, z: 0 },
    { id: 1, x: 100, z: 0 },
    { id: 2, x: 200, z: 0 },
    { id: 3, x: 100, z: 50 },
    { id: 4, x: 200, z: 100 },
  ],
  edges: [
    { a: 0, b: 1, kind: 'footway' },
    { a: 1, b: 2, kind: 'sidewalk', pts: [150, 20] },
    { a: 1, b: 3, kind: 'footway' },
    { a: 2, b: 4, kind: 'road' },
    { a: 0, b: 3, kind: 'footway', layer: -1 },
  ],
};
const WALK = new Set(['footway', 'sidewalk']);

describe('buildLifeGraph', () => {
  it('keeps wanted kinds, polylines and lengths; skips tunnels', () => {
    const g = buildLifeGraph(RAW, { kinds: WALK });
    expect(g.edges).toHaveLength(3);
    const curved = g.edges[1]!;
    expect(curved.pts).toEqual([100, 0, 150, 20, 200, 0]);
    expect(curved.length).toBeCloseTo(2 * Math.hypot(50, 20), 6);
    expect(g.adj[1]).toHaveLength(3);
  });

  it('drops edges that pass through blocked areas', () => {
    const g = buildLifeGraph(RAW, { kinds: WALK, blocked: (x, z) => x > 90 && x < 110 && z > 20 });
    expect(g.edges.map((e) => e.kind)).toEqual(['footway', 'sidewalk']);
  });

  it('survives garbage input', () => {
    expect(buildLifeGraph(null, { kinds: WALK }).edges).toEqual([]);
    expect(buildLifeGraph({ nodes: [1], edges: [{}] }, { kinds: WALK }).edges).toEqual([]);
  });
});

describe('pointAtDistance / walkers', () => {
  const g = buildLifeGraph(RAW, { kinds: WALK });

  it('interpolates along a polyline with direction', () => {
    const p = pointAtDistance(g.edges[1]!, g.edges[1]!.length / 4);
    expect(p.x).toBeCloseTo(125, 6);
    expect(p.z).toBeCloseTo(10, 6);
    expect(Math.hypot(p.dx, p.dz)).toBeCloseTo(1, 6);
  });

  it('walkers stay on the graph, never jump, and use all branches', () => {
    const rng = mulberry32(5);
    const w = { edge: 0, fwd: true, s: 0 };
    let prev = sampleWalker(g, w);
    const used = new Set<number>();
    for (let i = 0; i < 4000; i++) {
      advanceWalker(g, w, 1.4, rng);
      used.add(w.edge);
      const p = sampleWalker(g, w);
      expect(w.s).toBeGreaterThanOrEqual(0);
      expect(w.s).toBeLessThanOrEqual(g.edges[w.edge]!.length);
      expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(1.5);
      prev = { ...p };
    }
    expect(used.size).toBe(3);
  });

  it('turns around at a dead end', () => {
    const w = { edge: 0, fwd: false, s: 95 };
    advanceWalker(g, w, 10, mulberry32(1)); // passes node 0 (dead end)
    expect(w.fwd).toBe(true);
    expect(w.edge).toBe(0);
    expect(w.s).toBeCloseTo(5, 6);
  });
});

describe('spawn distribution', () => {
  it('finds hotspots by name and falls back to the origin', () => {
    const b = [{ name: 'Vari Hall', centroid: { x: 10, z: 20 } }];
    expect(findHotspots(b)).toEqual([{ x: 10, z: 20, radius: 140 }]);
    expect(findHotspots([])).toEqual([{ x: 0, z: 0, radius: 140 }]);
  });

  it('density is highest at hotspots and never zero', () => {
    const h = [{ x: 0, z: 0, radius: 100 }];
    expect(densityAt(0, 0, h)).toBeGreaterThan(densityAt(300, 0, h) * 5);
    expect(densityAt(5000, 0, h)).toBeGreaterThan(0);
  });

  it('puts more spawns near the hotspot than far away', () => {
    const g = buildLifeGraph(RAW, { kinds: WALK });
    applyDensityWeights(g, [{ x: 0, z: 0, radius: 60 }]);
    const spawns = pickSpawns(g, 2000, mulberry32(9));
    const byEdge = [0, 0, 0];
    for (const s of spawns) byEdge[s.edge]!++;
    expect(byEdge[0]!).toBeGreaterThan(byEdge[1]!);
    expect(spawns.every((s) => s.s >= 0 && s.s <= g.edges[s.edge]!.length)).toBe(true);
  });

  it('thins pedestrians at night', () => {
    expect(pedestrianCount(100, 0)).toBe(100);
    expect(pedestrianCount(100, 1)).toBe(25);
    expect(pedestrianCount(100, 0.5)).toBeLessThan(100);
    expect(pedestrianCount(100, 5)).toBe(25);
  });

  it('picks separated open flock sites', () => {
    const sites = pickFlockSites(4, mulberry32(3), (x) => x > -300);
    expect(sites.length).toBe(4);
    for (const s of sites) expect(s.x).toBeGreaterThan(-300);
    for (let i = 0; i < sites.length; i++)
      for (let j = i + 1; j < sites.length; j++)
        expect(Math.hypot(sites[i]!.x - sites[j]!.x, sites[i]!.z - sites[j]!.z)).toBeGreaterThan(
          159,
        );
  });
});

describe('vehicles', () => {
  const g = buildLifeGraph(RAW, { kinds: new Set(['footway', 'sidewalk', 'road']) });

  it('moves along the road at about cruise speed, in the right-hand lane', () => {
    const v = createVehicle({ edge: 0, fwd: true, s: 10 }, 8, 2);
    placeVehicle(g, v);
    // Heading +x (east): right-hand lane is to the south (+z).
    expect(v.heading).toBeCloseTo(Math.PI / 2, 6);
    expect(v.z).toBeCloseTo(2, 6);
    const rng = mulberry32(2);
    const x0 = v.x;
    for (let i = 0; i < 20; i++) stepVehicle(g, v, 0.1, rng);
    expect(v.x - x0).toBeGreaterThan(14);
    expect(v.x - x0).toBeLessThan(17);
  });

  it('keeps going for a long time without NaN, and slows for turns', () => {
    const v = createVehicle({ edge: 0, fwd: true, s: 0 }, 9, 1.7);
    placeVehicle(g, v);
    const rng = mulberry32(8);
    let minSpeed = Infinity;
    for (let i = 0; i < 6000; i++) {
      stepVehicle(g, v, 0.05, rng);
      minSpeed = Math.min(minSpeed, v.speed);
      expect(Number.isFinite(v.x + v.z + v.heading)).toBe(true);
    }
    expect(minSpeed).toBeLessThan(9);
    expect(minSpeed).toBeGreaterThan(2);
  });
});

describe('birds', () => {
  it('circle their flock site at a steady altitude', () => {
    const f = makeFlock({ x: 50, z: -20 }, mulberry32(4), 6);
    const out: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, roll: 0 };
    for (let t = 0; t < 200; t += 7) {
      for (let i = 0; i < 6; i++) {
        birdPose(f, i, t, out);
        const r = Math.hypot(out.x - f.x, out.z - f.z);
        expect(r).toBeGreaterThan(f.radius * 0.8);
        expect(r).toBeLessThan(f.radius * 1.2);
        expect(out.y).toBeGreaterThan(30);
        expect(out.y).toBeLessThan(80);
      }
    }
  });

  it('face along their direction of travel', () => {
    const f = makeFlock({ x: 0, z: 0 }, mulberry32(11), 3);
    const a: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, roll: 0 };
    const b: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, roll: 0 };
    birdPose(f, 0, 100, a);
    birdPose(f, 0, 100.01, b);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    expect(Math.cos(yaw - a.yaw)).toBeGreaterThan(0.95);
  });
});

describe('bus stops', () => {
  const g = buildLifeGraph(RAW, { kinds: new Set(['road']) });
  // The only road edge runs (200,0) -> (200,100).
  const stops = buildStops(g, [
    { x: 204, z: 50 }, // 4 m from the road, middle
    { x: 205, z: 53 }, // same cluster: merged
    { x: 500, z: 500 }, // far: ignored
  ]);

  it('snaps shelters to the road, merges clusters, ignores far ones', () => {
    expect(stops.count).toBe(1);
    const s = [...stops.byEdge.values()][0]![0]!;
    expect(s.d).toBeCloseTo(50, 0);
  });

  it('finds the next stop ahead only in the direction of travel', () => {
    expect(nextStop(stops, g, { edge: 0, fwd: true, s: 30 }, -1)!.ahead).toBeCloseTo(20, 0);
    expect(nextStop(stops, g, { edge: 0, fwd: true, s: 70 }, -1)).toBeNull();
    expect(nextStop(stops, g, { edge: 0, fwd: false, s: 30 }, -1)!.ahead).toBeCloseTo(20, 0);
    expect(nextStop(stops, g, { edge: 0, fwd: true, s: 30 }, 0)).toBeNull();
  });

  it('a bus stops 5-10 s at the stop, then drives on and does not stop again there', () => {
    const v = createVehicle({ edge: 0, fwd: true, s: 5 }, 8, 1.7);
    placeVehicle(g, v);
    const rng = mulberry32(3);
    const dt = 0.05;
    let stoppedFor = 0;
    let maxStopped = 0;
    let episodes = 0;
    let wasStopped = false;
    for (let i = 0; i < 20 * 60; i++) {
      stepVehicle(g, v, dt, rng, stops);
      const stopped = v.speed < 0.01;
      if (stopped) stoppedFor += dt;
      else if (wasStopped) {
        episodes++;
        maxStopped = Math.max(maxStopped, stoppedFor);
        stoppedFor = 0;
      }
      wasStopped = stopped;
      expect(Number.isFinite(v.x + v.z)).toBe(true);
    }
    expect(episodes).toBe(1);
    expect(maxStopped).toBeGreaterThanOrEqual(STOP_DWELL_MIN - 0.3);
    expect(maxStopped).toBeLessThanOrEqual(STOP_DWELL_MAX + 0.6);
  });
});

describe('pedestrian avoidance', () => {
  const out: Avoid = { speed: 1, offX: 0, offZ: 0 };
  it('ignores a distant player', () => {
    avoidPlayer(10, 0, 0, 0, out);
    expect(out).toEqual({ speed: 1, offX: 0, offZ: 0 });
  });
  it('slows and steps away from a close player', () => {
    avoidPlayer(1, 0, 0, 0, out);
    expect(out.speed).toBeLessThan(0.9);
    expect(out.speed).toBeGreaterThanOrEqual(0.25);
    expect(out.offX).toBeGreaterThan(0);
    expect(out.offZ).toBeCloseTo(0, 9);
    const near = out.speed;
    avoidPlayer(0.2, 0, 0, 0, out);
    expect(out.speed).toBeLessThan(near);
    avoidPlayer(AVOID_RADIUS, 0, 0, 0, out);
    expect(out.speed).toBe(1);
  });
  it('handles exact overlap', () => {
    avoidPlayer(0, 0, 0, 0, out);
    expect(Number.isFinite(out.offX)).toBe(true);
    expect(out.speed).toBeCloseTo(0.25, 6);
  });
});
