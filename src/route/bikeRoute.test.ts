/**
 * Bike mode plans step-free routes (bikes can't ride stairs) and re-plans on walk ↔ bike, on the
 * REAL campus data. From Vari Hall the walking routes to these buildings use steps.
 */
import buildingsRaw from '../../public/data/buildings.json?raw';
import navgraphRaw from '../../public/data/navgraph.json?raw';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useModeStore } from '../modes/modeStore';
import { travelDuration } from '../modes/travelTime';
import { usePlayerStore } from '../player/playerStore';
import { Terrain } from '../world/terrain';
import { parseNavGeometry, parseWorldBuildings } from '../world/worldData';
import type { WorldBuilding, WorldData } from '../world/worldData';
import { useWorldStore } from '../world/worldStore';
import type { StoreRoute } from './navContext';
import { avoidsSteps, needsReplan, routeHasSteps, useRouteStore } from './routeStore';
import { flight, routeRuntime, teleport } from './runtime';
import { buildingPlace } from './startPoint';
import { tickTracker } from './tracker';

/** Walking routes from the Vari Hall door to these use steps; step-free ones exist. */
const WITH_STEPS = ['SCL', 'CLH', 'LAS', 'TM'];

let buildings: WorldBuilding[] = [];
let vhDoor = { x: 0, z: 0 };
const id = (code: string) => buildings.find((b) => b.code === code)!.id;
const state = () => useRouteStore.getState();
const dispatch = (a: Parameters<ReturnType<typeof useModeStore.getState>['dispatch']>[0]) =>
  useModeStore.getState().dispatch(a);

function setPlayer(x: number, z: number) {
  usePlayerStore.setState({ position: { x, y: 0, z } });
}

beforeAll(() => {
  const terrain = new Terrain(
    { x0: -3000, z0: -3000, spacing: 100, width: 61, height: 61 },
    new Float32Array(61 * 61),
  );
  ({ buildings } = parseWorldBuildings(JSON.parse(buildingsRaw), terrain));
  const navRaw = JSON.parse(navgraphRaw);
  const nav = parseNavGeometry(navRaw);
  const data = {
    terrain,
    buildings,
    landuse: [],
    trees: { points: [], woods: [] },
    paths: nav.paths,
    navNodes: nav.nodes,
    navRaw,
    warnings: [],
  } as WorldData;
  useWorldStore.setState({ data, status: 'ready', rendered: true });
  const vh = buildings.find((b) => b.code === 'VH')!;
  vhDoor = { x: vh.entrances[0]!.x, z: vh.entrances[0]!.z };
});

beforeEach(() => {
  useModeStore.setState({ mode: 'walk', ground: 'walk', notice: null });
  state().setDestination(null);
  useRouteStore.setState({ stepFree: false, startPlace: null });
  teleport.request = null;
  flight.active = false;
  setPlayer(vhDoor.x, vhDoor.z);
});

describe('step-free rule', () => {
  it('is the toggle on foot and always on a bike', () => {
    expect(avoidsSteps(false, 'walk')).toBe(false);
    expect(avoidsSteps(true, 'walk')).toBe(true);
    expect(avoidsSteps(false, 'bike')).toBe(true);
    expect(avoidsSteps(true, 'bike')).toBe(true);
  });

  it('replans only when the rule changes and the route is wrong for it', () => {
    const withSteps = { steps: [{ kind: 'steps' }] } as StoreRoute;
    const flat = { steps: [{ kind: 'left' }] } as StoreRoute;
    expect(needsReplan(true, true, withSteps, 'navigating')).toBe(false);
    expect(needsReplan(false, false, withSteps, 'navigating')).toBe(false);
    expect(needsReplan(true, false, withSteps, 'navigating')).toBe(true);
    expect(needsReplan(true, false, flat, 'navigating')).toBe(false); // already fine for a bike
    expect(needsReplan(false, true, flat, 'navigating')).toBe(true); // stairs may be shorter
    expect(needsReplan(true, false, null, 'no-route')).toBe(true);
    expect(needsReplan(false, true, null, 'no-route')).toBe(true);
  });
});

describe('bike routes on real data', () => {
  it.each(WITH_STEPS)('%s: walking uses steps, biking does not', (code) => {
    state().setDestination(id(code));
    const walk = state().route!;
    expect(routeHasSteps(walk)).toBe(true);
    expect(state().plannedStepFree).toBe(false);

    dispatch('toggleBike');
    const bike = state().route!;
    expect(state().status).toBe('navigating');
    expect(bike).not.toBe(walk);
    expect(routeHasSteps(bike)).toBe(false);
    expect(state().plannedStepFree).toBe(true);
    expect(state().stepFree).toBe(false); // the user's toggle is untouched

    dispatch('toggleBike'); // back on foot: the original route
    const again = state().route!;
    expect(routeHasSteps(again)).toBe(true);
    expect(again.length).toBeCloseTo(walk.length, 6);
    expect(again.polyline).toEqual(walk.polyline);
  });

  it('plans step-free when a destination is chosen while biking', () => {
    dispatch('toggleBike');
    for (const code of WITH_STEPS) {
      state().setDestination(id(code));
      expect(routeHasSteps(state().route!)).toBe(false);
    }
  });

  it('keeps the step-free setting when getting off the bike with the toggle on', () => {
    useRouteStore.setState({ stepFree: true });
    state().setDestination(id('SCL'));
    const before = state().route;
    const version = routeRuntime.routeVersion;
    dispatch('toggleBike');
    dispatch('toggleBike');
    expect(state().route).toBe(before); // nothing to change: no replans at all
    expect(routeRuntime.routeVersion).toBe(version);
    expect(routeHasSteps(state().route!)).toBe(false);
  });

  it('does not replan when mounting on a route without steps', () => {
    state().setDestination(id('VC')); // no steps from Vari Hall
    const before = state().route!;
    expect(routeHasSteps(before)).toBe(false);
    const version = routeRuntime.routeVersion;
    dispatch('toggleBike');
    expect(state().route).toBe(before);
    expect(routeRuntime.routeVersion).toBe(version);
    dispatch('toggleBike');
    expect(state().route).toBe(before);
  });

  it('fly keeps the route it took off with; landing on the other ground mode replans', () => {
    state().setDestination(id('SCL'));
    dispatch('toggleBike');
    const bike = state().route;
    dispatch('toggleFly'); // take off from the bike
    expect(state().route).toBe(bike);
    dispatch('exitFly'); // land back on the bike
    expect(state().route).toBe(bike);
    dispatch('toggleFly');
    dispatch('toggleBike'); // from fly: lands on the bike, still a bike
    expect(state().route).toBe(bike);
    dispatch('toggleBike'); // walk
    expect(routeHasSteps(state().route!)).toBe(true);
  });

  it('a started route replans in place (still started, from the player)', () => {
    state().setDestination(id('CLH'));
    state().start();
    const walk = state().route!;
    const mid = walk.polyline[1]!;
    setPlayer(mid[0], mid[1]);
    dispatch('toggleBike');
    const s = state();
    expect(s.started).toBe(true);
    expect(s.status).toBe('navigating');
    expect(routeHasSteps(s.route!)).toBe(false);
    expect(s.route!.polyline[0]![0]).toBeCloseTo(mid[0], 0);
  });

  it('reroutes while biking stay step-free, and a mode switch adds no extra reroute', () => {
    state().setDestination(id('SCL'));
    state().start();
    dispatch('toggleBike');
    const v0 = routeRuntime.routeVersion;
    // Ride the bike route for a while: no reroutes from the switch.
    const route = state().route!;
    for (let i = 0; i < 30; i++) {
      const p = route.polyline[Math.min(i, route.polyline.length - 1)]!;
      setPlayer(p[0], p[1]);
      tickTracker(100_000 + i * 100);
    }
    expect(routeRuntime.routeVersion).toBe(v0);
    // Off the route: the reroute is still step-free.
    state().reroute();
    expect(routeHasSteps(state().route!)).toBe(false);
    expect(state().plannedStepFree).toBe(true);
  });

  it('a preview from a start place keeps the start place when switching', () => {
    const place = buildingPlace(buildings.find((b) => b.code === 'VH')!);
    state().setStartPlace(place);
    state().setDestination(id('SCL'));
    dispatch('toggleBike');
    expect(state().startPlace).toBe(place);
    expect(state().started).toBe(false);
    expect(routeHasSteps(state().route!)).toBe(false);
  });

  it('says to get off the bike when there is no step-free way', () => {
    dispatch('toggleBike');
    state().setDestination(id('MC'));
    expect(state().status).toBe('no-route');
    expect(state().message).toMatch(/get off the bike/i);
    dispatch('toggleBike'); // walking: the route with steps is found
    expect(state().status).toBe('navigating');
    expect(state().message).toBeNull();
  });

  it('bike times use the step-free route (no stairs walked)', () => {
    state().setDestination(id('SCL'));
    dispatch('toggleBike');
    const r = state().route!;
    expect(travelDuration(r, 'bike')).toBeLessThan(r.duration);
  });

  it('does not replan after arrival', () => {
    state().setDestination(id('SCL'));
    useRouteStore.setState({ status: 'arrived' });
    const before = state().route;
    dispatch('toggleBike');
    expect(state().route).toBe(before);
    expect(state().status).toBe('arrived');
  });
});
