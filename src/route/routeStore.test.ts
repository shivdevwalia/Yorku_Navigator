import buildingsRaw from '../../public/data/buildings.json?raw';
import navgraphRaw from '../../public/data/navgraph.json?raw';
import { Terrain } from '../world/terrain';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayerStore } from '../player/playerStore';
import { parseNavGeometry, parseWorldBuildings } from '../world/worldData';
import type { WorldBuilding, WorldData } from '../world/worldData';
import { useWorldStore } from '../world/worldStore';
import { applyDeepLink, useRouteStore } from './routeStore';
import { flight, routeRuntime, teleport } from './runtime';
import { buildingPlace, stationsFromPois } from './startPoint';
import poisRaw from '../../public/data/pois.json?raw';
import { tickTracker } from './tracker';
import { input } from '../player/input';
import { useModeStore } from '../modes/modeStore';

let vhEntrance = { x: 0, z: 0 };
let scottId = '';
let allBuildings: WorldBuilding[] = [];
const getBuilding = (code: string) => allBuildings.find((b) => b.code === code)!;

function setPlayer(x: number, z: number) {
  usePlayerStore.setState({ position: { x, y: 0, z } });
}

beforeAll(() => {
  const terrain = new Terrain(
    { x0: -3000, z0: -3000, spacing: 100, width: 61, height: 61 },
    new Float32Array(61 * 61),
  );
  const { buildings } = parseWorldBuildings(JSON.parse(buildingsRaw), terrain);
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
  allBuildings = buildings;
  vhEntrance = { x: vh.entrances[0]!.x, z: vh.entrances[0]!.z };
  scottId = buildings.find((b) => b.code === 'SCL')!.id;
});

beforeEach(() => {
  useRouteStore.getState().setDestination(null);
  useRouteStore.setState({ stepFree: false, startPlace: null });
  teleport.request = null;
  flight.active = false;
  setPlayer(vhEntrance.x, vhEntrance.z);
});

describe('route store', () => {
  it('has the documented shape and starts idle', () => {
    const s = useRouteStore.getState();
    expect(s.status).toBe('idle');
    expect(s.destination).toBeNull();
    expect(s.route).toBeNull();
    expect(typeof s.setDestination).toBe('function');
  });

  it('plans a route and highlights the building', () => {
    useRouteStore.getState().setDestination(scottId);
    const s = useRouteStore.getState();
    expect(s.status).toBe('navigating');
    expect(s.destination?.name).toMatch(/Scott/);
    expect(s.route!.polyline.length).toBeGreaterThan(1);
    expect(s.route!.steps.at(-1)!.kind).toBe('arrive');
    expect(useWorldStore.getState().highlightedId).toBe(scottId);
  });

  it('clears everything on cancel', () => {
    useRouteStore.getState().setDestination(scottId);
    useRouteStore.getState().cancel();
    const s = useRouteStore.getState();
    expect(s.status).toBe('idle');
    expect(s.route).toBeNull();
    expect(useWorldStore.getState().highlightedId).toBeNull();
  });

  it('says to walk closer to a path when the player is far from the network', () => {
    setPlayer(50000, 50000);
    useRouteStore.getState().setDestination(scottId);
    const s = useRouteStore.getState();
    expect(s.status).toBe('no-route');
    expect(s.message).toMatch(/closer to a path/i);
    expect(s.destination).not.toBeNull();
  });

  it('recovers by itself once the player is back near a path', () => {
    setPlayer(50000, 50000);
    useRouteStore.getState().setDestination(scottId);
    tickTracker(9_000); // notes where the player was when planning failed
    setPlayer(vhEntrance.x, vhEntrance.z);
    tickTracker(12_000);
    expect(useRouteStore.getState().status).toBe('navigating');
  });

  it('replans when the step-free toggle changes', () => {
    useRouteStore.getState().setDestination(scottId);
    const before = useRouteStore.getState().route;
    useRouteStore.getState().setStepFree(true);
    const s = useRouteStore.getState();
    expect(s.stepFree).toBe(true);
    expect(s.route).not.toBe(before);
    expect(s.route?.steps.some((x) => x.kind === 'steps') ?? false).toBe(false);
  });
});

describe('live tracking', () => {
  it('trims the route as the player walks and reports the remaining distance', () => {
    useRouteStore.getState().setDestination(scottId);
    const route = useRouteStore.getState().route!;
    const mid = route.polyline[Math.floor(route.polyline.length / 2)]!;
    setPlayer(mid[0], mid[1]);
    tickTracker(1000);
    const p = useRouteStore.getState().progress!;
    expect(p.along).toBeGreaterThan(0);
    expect(p.remainingLength).toBeLessThan(route.length);
    expect(p.remainingPolyline[0]![0]).toBeCloseTo(mid[0], 0);
    expect(routeRuntime.along).toBeCloseTo(p.along, 3);
  });

  it('arrives within 6 m of the entrance (the visit radius)', () => {
    useRouteStore.getState().setDestination(scottId);
    const route = useRouteStore.getState().route!;
    const end = route.polyline.at(-1)!;
    setPlayer(end[0] + 8, end[1]);
    tickTracker(1000);
    expect(useRouteStore.getState().status).toBe('navigating');
    setPlayer(end[0] + 5, end[1]);
    tickTracker(1100);
    expect(useRouteStore.getState().status).toBe('arrived');
    useRouteStore.getState().finishArrival();
    expect(useRouteStore.getState().status).toBe('idle');
  });

  it('reroutes after 2 s more than 25 m off the route', () => {
    useRouteStore.getState().setDestination(scottId);
    const first = useRouteStore.getState().route!;
    // A real path point far from the route: the VH entrance's neighbour 60 m east of the route start.
    const far = { x: first.polyline[0]![0] + 80, z: first.polyline[0]![1] };
    setPlayer(far.x, far.z);
    tickTracker(1000);
    expect(useRouteStore.getState().route).toBe(first); // not yet
    tickTracker(3200);
    const s = useRouteStore.getState();
    expect(s.route).not.toBe(first);
    expect(s.status === 'navigating' || s.status === 'no-route').toBe(true);
  });

  it('teleports to the entrance by queueing a request for the controller', () => {
    useRouteStore.getState().setDestination(scottId);
    useRouteStore.getState().teleportToDestination();
    const end = useRouteStore.getState().route!.polyline.at(-1)!;
    expect(teleport.request).not.toBeNull();
    expect(Math.hypot(teleport.request!.x - end[0], teleport.request!.z - end[1])).toBeLessThan(4);
  });

  it('teleporting carries the camera yaw in the request instead of turning the look input', () => {
    // The look input is shared with the drone (fly mode) and the overview camera: writing the turn
    // there swung the drone view by ~66° on Teleport. The follow camera applies the yaw on snap.
    useRouteStore.getState().setDestination(scottId);
    input.lookYaw = 0;
    useModeStore.setState({ mode: 'fly' });
    try {
      useRouteStore.getState().teleportToDestination();
    } finally {
      useModeStore.setState({ mode: 'walk' });
    }
    expect(input.lookYaw).toBe(0);
    const r = teleport.request!;
    expect(r.cameraYaw).toBeCloseTo(r.heading + Math.PI, 9);
  });
});

describe('start places', () => {
  const stations = stationsFromPois(JSON.parse(poisRaw));
  const york = stations[0]!;

  it('plans from a station entrance instead of the player', () => {
    useRouteStore.getState().setStartPlace(york);
    useRouteStore.getState().setDestination(scottId);
    const s = useRouteStore.getState();
    expect(s.startPlace?.id).toBe(york.id);
    expect(s.status).toBe('navigating');
    const a = s.route!.polyline[0]!;
    expect(york.points.some((p) => Math.hypot(p.x - a[0], p.z - a[1]) < 1)).toBe(true);
  });

  it('re-plans when the start changes, and back to my position', () => {
    useRouteStore.getState().setDestination(scottId);
    const mine = useRouteStore.getState().route!;
    useRouteStore.getState().setStartPlace(york);
    const fromStation = useRouteStore.getState().route!;
    expect(fromStation.polyline[0]).not.toEqual(mine.polyline[0]);
    useRouteStore.getState().setStartPlace(null);
    expect(useRouteStore.getState().route!.polyline[0]).toEqual(mine.polyline[0]);
  });

  it('does not reroute from the player while previewing; Go moves the player to the start', () => {
    useRouteStore.getState().setStartPlace(york);
    useRouteStore.getState().setDestination(scottId);
    const route = useRouteStore.getState().route!;
    tickTracker(1000);
    tickTracker(5000);
    expect(useRouteStore.getState().route).toBe(route); // the player is far from it: no reroute
    useRouteStore.getState().start();
    const s = useRouteStore.getState();
    expect(s.started).toBe(true);
    expect(s.startPlace).toBeNull();
    expect(teleport.request).not.toBeNull();
    // A couple of metres along the route from the station entrance, not on the entrance itself.
    const a = route.polyline[0]!;
    const d = Math.hypot(teleport.request!.x - a[0], teleport.request!.z - a[1]);
    expect(d).toBeGreaterThan(1);
    expect(d).toBeLessThan(31);
  });

  it('choosing the building you stand at shows the card instead of arriving; Go arrives (NAV-05)', () => {
    useRouteStore.getState().setDestination(scottId);
    const end = useRouteStore.getState().route!.polyline.at(-1)!;
    setPlayer(end[0] + 3, end[1]);
    useRouteStore.getState().setDestination(scottId);
    expect(useRouteStore.getState().here).toBe(true);
    tickTracker(1000);
    tickTracker(1500);
    expect(useRouteStore.getState().status).toBe('navigating');
    useRouteStore.getState().start();
    expect(useRouteStore.getState().status).toBe('arrived');
  });

  it('a few metres from the door (the spawn is ~8 m from Vari Hall) is still "here" (NAV-05)', () => {
    useRouteStore.getState().setDestination(scottId);
    const end = useRouteStore.getState().route!.polyline.at(-1)!;
    setPlayer(end[0] + 9, end[1]);
    useRouteStore.getState().setDestination(scottId);
    expect(useRouteStore.getState().here).toBe(true);
    // Walking away turns it into a normal route, which then arrives at the door as usual.
    setPlayer(end[0] + 40, end[1]);
    tickTracker(3000);
    expect(useRouteStore.getState().here).toBe(false);
    setPlayer(end[0] + 2, end[1]);
    tickTracker(4000);
    expect(useRouteStore.getState().status).toBe('arrived');
  });

  it('"here" also needs a short route: a door 12 m away by air but far by path is a normal route', () => {
    // Around Scott's door: wherever it says "You're here", the walk there is at most 20 m.
    useRouteStore.getState().setDestination(scottId);
    const end = useRouteStore.getState().route!.polyline.at(-1)!;
    let checked = 0;
    for (let a = 0; a < 2 * Math.PI; a += Math.PI / 8) {
      setPlayer(end[0] + 11 * Math.sin(a), end[1] + 11 * Math.cos(a));
      useRouteStore.getState().setDestination(scottId);
      const s = useRouteStore.getState();
      if (!s.route) continue;
      checked++;
      expect(s.here).toBe(s.route.length <= 20);
    }
    expect(checked).toBeGreaterThan(0);
    // Somewhere on campus a door is within 12 m in a straight line but much further by path
    // (behind its own wall): that is not "here".
    let far: string | null = null;
    for (const b of allBuildings.filter((x) => x.code)) {
      const e = b.entrances[0];
      if (!e || far) continue;
      for (let k = 0; k < 8 && !far; k++) {
        const ang = (k * Math.PI) / 4;
        setPlayer(e.x + 11 * Math.sin(ang), e.z + 11 * Math.cos(ang));
        useRouteStore.getState().setDestination(b.id);
        const s = useRouteStore.getState();
        const end = s.route?.polyline.at(-1);
        if (!s.route || !end) continue;
        const pos = usePlayerStore.getState().position;
        if (Math.hypot(pos.x - end[0], pos.z - end[1]) <= 12 && s.route.length > 20) {
          expect(s.here).toBe(false);
          far = `${b.code} ${s.route.length.toFixed(0)} m`;
        }
      }
    }
    expect(far).not.toBeNull();
  });

  it('does not reroute while flying the drone with movement keys held (no-progress detector)', () => {
    useRouteStore.getState().setDestination(scottId);
    const route = useRouteStore.getState().route!;
    const a = route.polyline[0]!;
    setPlayer(a[0], a[1]); // on the route, not moving
    useRouteStore.getState().start();
    const version = routeRuntime.routeVersion;
    input.moveY = 1;
    try {
      useModeStore.setState({ mode: 'fly' });
      for (let t = 100_000; t <= 120_000; t += 100) tickTracker(t);
      expect(routeRuntime.routeVersion).toBe(version);
      expect(useRouteStore.getState().route).toBe(route);
      // The same keys while walking, pinned in place: that is stuck, and it reroutes.
      useModeStore.setState({ mode: 'walk' });
      for (let t = 120_100; t <= 126_000; t += 100) tickTracker(t);
      expect(routeRuntime.routeVersion).toBeGreaterThan(version);
    } finally {
      input.moveY = 0;
      useModeStore.setState({ mode: 'walk' });
    }
  });

  it('starts from a building and ignores a start that is the destination', () => {
    const vh = getBuilding('VH');
    useRouteStore.getState().setStartPlace(buildingPlace(vh));
    useRouteStore.getState().setDestination(scottId);
    expect(useRouteStore.getState().startPlace?.id).toBe(vh.id);
    useRouteStore.getState().setDestination(vh.id);
    expect(useRouteStore.getState().startPlace).toBeNull();
  });

  it('forgets the start place on cancel', () => {
    useRouteStore.getState().setStartPlace(york);
    useRouteStore.getState().setDestination(scottId);
    useRouteStore.getState().cancel();
    expect(useRouteStore.getState().startPlace).toBeNull();
  });
});

describe('deep links', () => {
  it('opens a room link (?to=CLH 110) at the building, keeping the room', () => {
    const urls: string[] = [];
    vi.stubGlobal('window', {
      location: { search: '?to=CLH%20110', pathname: '/', hash: '' },
      history: { replaceState: (_s: unknown, _t: string, url: string) => urls.push(url) },
    });
    try {
      setPlayer(-112, 37);
      expect(applyDeepLink()).toBe(true);
      const d = useRouteStore.getState().destination;
      expect(d?.code).toBe('CLH');
      expect(d?.room).toBe('110');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
