import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../public/data/buildings.json?raw';
import navRaw from '../../public/data/navgraph.json?raw';
import {
  CAMERA_DEFAULT_DISTANCE,
  CAMERA_DEFAULT_PITCH,
  CAMERA_PIVOT_HEIGHT,
  orbitOffset,
} from '../player/cameraMath';
import { RealWorld } from '../world/RealWorld';
import { findSpawn } from '../world/spawn';
import { Terrain } from '../world/terrain';
import { parseNavGeometry, parseWorldBuildings } from '../world/worldData';
import {
  MIN_ROOF_CLEARANCE,
  approachPenalty,
  ensureRoofClearance,
  indexRoofs,
  roofTopNear,
  worstRoofDeficit,
} from './introClearance';
import { buildIntroPath } from './introPath';
import type { Waypoint } from './introPath';
import { INTRO_STOPS, OPENER_DISTANCE, OPENER_PITCH_DEG, buildIntroWaypoints } from './introStops';

const square = (x: number, z: number, s: number) => [
  { x: x - s, z: z - s },
  { x: x + s, z: z - s },
  { x: x + s, z: z + s },
  { x: x - s, z: z + s },
];
const wp = (x: number, y: number, z: number): Waypoint => ({
  pos: { x, y, z },
  look: { x: x + 10, y: 0, z },
});

describe('roofTopNear', () => {
  const roofs = indexRoofs([{ outline: square(0, 0, 10), top: 30 }]);
  it('finds a roof under or within the radius, nothing far away', () => {
    expect(roofTopNear(0, 0, roofs)).toBe(30);
    expect(roofTopNear(25, 0, roofs, 18)).toBe(30); // 15 m from the edge
    expect(roofTopNear(60, 0, roofs, 18)).toBe(-Infinity);
  });
});

describe('ensureRoofClearance', () => {
  const roofs = [{ outline: square(0, 0, 40), top: 40 }];
  const wps = [wp(-300, 90, 0), wp(0, 50, 0), wp(300, 90, 0), wp(320, 20, 0)];

  it('detects a pass that is too low, then lifts it clear', () => {
    expect(
      worstRoofDeficit(wps, indexRoofs(roofs), MIN_ROOF_CLEARANCE, 0.66).deficit,
    ).toBeGreaterThan(5);
    const fixed = ensureRoofClearance(wps, roofs);
    const path = buildIntroPath(fixed);
    const uMax = path.waypointU[fixed.length - 2]!;
    expect(
      worstRoofDeficit(fixed, indexRoofs(roofs), MIN_ROOF_CLEARANCE, uMax).deficit,
    ).toBeLessThanOrEqual(0.01);
  });

  it('keeps the final pose and never lowers a waypoint', () => {
    const fixed = ensureRoofClearance(wps, roofs);
    expect(fixed[fixed.length - 1]!.pos).toEqual(wps[wps.length - 1]!.pos);
    fixed.forEach((w, i) => expect(w.pos.y).toBeGreaterThanOrEqual(wps[i]!.pos.y));
  });

  it('is a no-op without roofs', () => {
    expect(ensureRoofClearance(wps, []).map((w) => w.pos)).toEqual(wps.map((w) => w.pos));
  });
});

describe('real campus intro path', () => {
  const flat = new Terrain(
    { x0: -2000, z0: -2000, spacing: 100, width: 41, height: 41 },
    new Float32Array(41 * 41),
  );
  const { buildings } = parseWorldBuildings(JSON.parse(buildingsRaw), flat);
  const end: Waypoint = { pos: { x: -120, y: 6, z: 100 }, look: { x: -120, y: 1.5, z: 94 } };
  const roofs = buildings.map((b) => ({ outline: b.outline, top: b.top }));
  const stops = buildings.map((b) => ({
    id: b.id,
    centroid: b.centroid,
    base: b.base,
    top: b.top,
  }));

  it('clears every roof, including the Vari Hall wings', () => {
    const wps = buildIntroWaypoints(stops, { ground: () => 0, end, roofs });
    const path = buildIntroPath(wps);
    const uMax = path.waypointU[wps.length - 2]!;
    const { deficit } = worstRoofDeficit(wps, indexRoofs(roofs), MIN_ROOF_CLEARANCE, uMax);
    expect(deficit).toBeLessThanOrEqual(0.05);
  });

  it('opens with a steep look-down so the horizon is out of frame', () => {
    const wps = buildIntroWaypoints(stops, { ground: () => 0, end, roofs });
    const o = wps[0]!;
    const horiz = Math.hypot(o.look.x - o.pos.x, o.look.z - o.pos.z);
    const pitch = (Math.atan2(o.pos.y - o.look.y, horiz) * 180) / Math.PI;
    expect(INTRO_STOPS.length).toBeGreaterThan(0);
    expect(horiz).toBeCloseTo(OPENER_DISTANCE, 0);
    expect(pitch).toBeGreaterThanOrEqual(OPENER_PITCH_DEG - 0.5);
    // Half the 55° vertical FOV, plus margin: the top of the frame still points below the horizon.
    expect(pitch).toBeGreaterThan(27.5 + 8);
  });
});

describe('final approach to the default Vari Hall spawn (UI-07)', () => {
  const flat = new Terrain(
    { x0: -2000, z0: -2000, spacing: 100, width: 41, height: 41 },
    new Float32Array(41 * 41),
  );
  const { buildings } = parseWorldBuildings(JSON.parse(buildingsRaw), flat);
  const nav = parseNavGeometry(JSON.parse(navRaw));
  const solids = buildings.map((b) => ({ id: b.id, outline: b.outline, top: b.top }));
  const spawn = findSpawn(
    buildings,
    nav.nodes,
    new RealWorld(flat, solids),
    'VH',
    undefined,
    nav.paths,
  );
  const pivot = { x: spawn.x, y: CAMERA_PIVOT_HEIGHT, z: spawn.z };
  const off = orbitOffset(spawn.heading + Math.PI, CAMERA_DEFAULT_PITCH, CAMERA_DEFAULT_DISTANCE);
  const end: Waypoint = {
    pos: { x: pivot.x + off.x, y: pivot.y + off.y, z: pivot.z + off.z },
    look: pivot,
  };
  // Outlines plus taller parts (the rotunda), as IntroCamera passes them.
  const roofs = buildings.flatMap((b) => [
    { outline: b.outline, top: b.top },
    ...b.parts.map((p) => ({ outline: p.outline, top: b.base + p.height })),
  ]);
  const stops = buildings.map((b) => ({
    id: b.id,
    centroid: b.centroid,
    base: b.base,
    top: b.top,
  }));

  it('the straight swoop would pass right over the rotunda', () => {
    const plain = buildIntroWaypoints(stops, { ground: () => 0, end });
    expect(approachPenalty(plain, indexRoofs(roofs))).toBeGreaterThan(0);
  });

  it('the chosen approach stays clear of it and still ends on the follow pose', () => {
    const wps = buildIntroWaypoints(stops, { ground: () => 0, end, roofs });
    expect(approachPenalty(wps, indexRoofs(roofs))).toBeLessThanOrEqual(0);
    expect(wps[wps.length - 1]!.pos).toEqual(end.pos);
    const swoop = wps[wps.length - 2]!;
    const d = Math.hypot(swoop.pos.x - end.look.x, swoop.pos.z - end.look.z);
    expect(d).toBeGreaterThan(15); // still a swoop, not a hover over the player
  });
});
