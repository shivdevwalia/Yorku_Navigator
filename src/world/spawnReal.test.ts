/**
 * Spawn / teleport / "Go" placement on the REAL campus (NAV-02, GAME-11, WALK-01): for every
 * building code the player must land outside every wall, with room to walk ahead. Also prints the
 * QA report's detour numbers from the default spawn (NAV-09).
 */
import buildingsRaw from '../../public/data/buildings.json?raw';
import navgraphRaw from '../../public/data/navgraph.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadRealTerrain } from '../core/realCampus.testutil';
import { buildingSolids } from '../core/walkable';
import { buildNavContext, isFreeFor, planToBuilding } from '../route/navContext';
import type { NavContext } from '../route/navContext';
import { arrivalStandPoint, hasRoomAhead, startStandPoint } from '../route/standPoint';
import type { FreeFn } from '../route/standPoint';
import { buildingPlace, resolveStartQuery } from '../route/startPoint';
import { hasArrived } from '../route/tracking';
import { RealWorld } from './RealWorld';
import type { SolidBuilding } from './RealWorld';
import { cameraHasRoom, findSpawn } from './spawn';
import type { Spawn } from './spawn';
import { parseNavGeometry, parseWorldBuildings } from './worldData';
import type { NavPath, WorldBuilding } from './worldData';
import type { Vec2 } from './WorldQuery';

let buildings: WorldBuilding[];
let coded: WorldBuilding[];
let world: RealWorld;
let ctx: NavContext;
let nodes: Vec2[];
let paths: NavPath[];
let free: FreeFn;
let spawn: Spawn;

beforeAll(async () => {
  const terrain = await loadRealTerrain();
  buildings = parseWorldBuildings(JSON.parse(buildingsRaw), terrain).buildings;
  coded = buildings.filter((b) => b.code);
  // The world's colliders, as worldStore builds them (without the procedural props).
  // Same volumes as worldStore and routing, passage cuts included.
  const solids: SolidBuilding[] = buildings.flatMap((b) => buildingSolids(b, b.base));
  world = new RealWorld(terrain, solids);
  ({ paths, nodes } = parseNavGeometry(JSON.parse(navgraphRaw)));
  ctx = buildNavContext(buildings, JSON.parse(navgraphRaw), (x, z) => terrain.heightAt(x, z))!;
  const solidFree = isFreeFor(ctx.solids);
  free = (x, z) => {
    if (!solidFree(x, z) || world.buildingAt(x, z) !== null) return false;
    const out = world.resolveCollision({ x, z }, { x, z }, 0.5);
    return Math.hypot(out.x - x, out.z - z) < 0.05;
  };
  spawn = findSpawn(buildings, nodes, world, 'VH', undefined, paths);
}, 180_000);

/** Not inside a wall, not touching one, and 2 m of free space in the facing direction. */
function standsWell(p: { x: number; z: number; heading: number }): boolean {
  return world.buildingAt(p.x, p.z) === null && hasRoomAhead(p, free);
}

describe('placing the player on the real campus', { timeout: 180_000 }, () => {
  it('spawns outside every building, with room ahead, for every building code (?from=)', () => {
    const bad: string[] = [];
    for (const b of coded) {
      const s = findSpawn(buildings, nodes, world, b.code!, undefined, paths);
      if (!standsWell(s)) bad.push(`${b.code} (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
    }
    expect(bad).toEqual([]);
  });

  it('?from= starts give the follow camera room behind the player (MODE-16: Bethune)', () => {
    // As worldStore does it: the place's door stand points, dressed as an outline-less building.
    const cramped: string[] = [];
    for (const b of coded) {
      const place = resolveStartQuery(b.code!, buildings, [])!;
      const start: WorldBuilding = {
        ...b,
        code: '__from',
        outline: [],
        holes: [],
        centroid: place.points[0]!,
        entrances: place.points.map((p) => ({ x: p.x, z: p.z, type: 'yes', synthetic: false })),
        parts: [],
      };
      const s = findSpawn([start], nodes, world, '__from', undefined, paths);
      if (!standsWell(s)) cramped.push(`${b.code} stands badly`);
      if (!cameraHasRoom(world, s, s.heading)) cramped.push(b.code!);
    }
    console.log(`?from= starts without camera room: ${cramped.length}/${coded.length}`, cramped);
    expect(cramped).not.toContain('BC');
    // Was 11 problems before (5 without camera room, BC among them). `findSpawn` checks the steps ahead
    // with the routing clearance (0.6 m), so VH (a node by the Vari Hall north link) and CC stand well.
    expect(cramped).toEqual([]);
  });

  it('teleports in front of every destination, outside its walls', () => {
    const bad: string[] = [];
    for (const b of coded) {
      const r = planToBuilding(ctx, spawn, b, { stepFree: false });
      if (!r.ok) {
        bad.push(`${b.code}: ${r.reason}`);
        continue;
      }
      const p = arrivalStandPoint(r.polyline, free);
      if (world.buildingAt(p.x, p.z) !== null || !free(p.x, p.z))
        bad.push(`${b.code} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
    }
    expect(bad).toEqual([]);
  });

  it('Teleport arrives at every destination: within the arrival radius, on free ground', () => {
    // Teleport stands you before the door; the tracker must then fire the arrival (it did not for
    // DB and TFC, whose door links run along a wall: 28.5 m and 19.5 m out).
    const bad: string[] = [];
    let checked = 0;
    for (const stepFree of [false, true]) {
      for (const b of coded) {
        const r = planToBuilding(ctx, spawn, b, { stepFree });
        if (!r.ok) continue;
        checked++;
        const p = arrivalStandPoint(r.polyline, free);
        const door = r.polyline[r.polyline.length - 1]!;
        const d = Math.hypot(p.x - door[0], p.z - door[1]);
        if (!hasArrived(p, { x: door[0], z: door[1] }) || !free(p.x, p.z))
          bad.push(`${b.code}${stepFree ? ' (step-free)' : ''}: ${d.toFixed(1)} m`);
      }
    }
    expect(checked).toBeGreaterThan(coded.length);
    expect(bad).toEqual([]);
  });

  it('"Go" from every building starts outside, facing along the route with room to walk', () => {
    const vh = coded.find((b) => b.code === 'VH')!;
    const target = coded.find((b) => b.code === 'SCL')!;
    const bad: string[] = [];
    for (const b of coded) {
      const dest = b === target ? vh : target;
      const place = buildingPlace(b);
      let best: ReturnType<typeof planToBuilding> | null = null;
      for (const pt of place.points) {
        const r = planToBuilding(ctx, pt, dest, { stepFree: false });
        if (r.ok && (!best || !best.ok || r.duration < best.duration)) best = r;
      }
      if (!best || !best.ok) {
        bad.push(`${b.code}: no route`);
        continue;
      }
      const p = startStandPoint(best.polyline, free);
      if (!standsWell(p)) bad.push(`${b.code} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
    }
    expect(bad).toEqual([]);
  });

  it('QA detours from the default spawn (NAV-09)', () => {
    const rows: string[] = [];
    for (const code of ['CSQ', 'SCL', 'CLH', 'DB', 'LAS', 'R', 'BSB']) {
      const b = buildings.find((x) => x.code === code)!;
      const r = planToBuilding(ctx, spawn, b, { stepFree: false });
      expect(r.ok, code).toBe(true);
      if (!r.ok) continue;
      const crow = Math.hypot(r.entrance.x - spawn.x, r.entrance.z - spawn.z);
      rows.push(
        `${code}: ${r.length.toFixed(0)} m vs ${crow.toFixed(0)} m straight (${(r.length / crow).toFixed(2)}x), ` +
          r.steps
            .slice(0, 3)
            .map((s) => `${s.text} @${s.distanceFromStart.toFixed(0)}`)
            .join('; ') +
          ` | ${r.polyline
            .slice(0, 4)
            .map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`)
            .join(' ')}`,
      );
      // Measured 2026-12-18 after the Vari Hall north link (overrides `vari-hall-north-plaza`): CSQ 2.23,
      // SCL 1.72, CLH 1.58, DB 1.59, LAS 1.42, R 1.41 (was 2.63), BSB 1.36 (was 5.24).
      const max = code === 'R' || code === 'BSB' ? 1.5 : 2.5;
      expect(r.length / crow, code).toBeLessThan(max);
    }
    console.log(`spawn (${spawn.x.toFixed(1)}, ${spawn.z.toFixed(1)})\n` + rows.join('\n'));
  });
});
