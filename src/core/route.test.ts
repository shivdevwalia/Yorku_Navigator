import { describe, expect, it } from 'vitest';
import { parseBuildings } from './data';
import { buildNavGraph, loadNavGraph } from './navgraph';
import {
  bearingOf,
  buildSteps,
  cardinalOf,
  classifyTurn,
  hasLandmarkName,
  makeLandmarkLookup,
  planRoute,
  simplifyPolyline,
  turnAngle,
  type RouteDestination,
  type RoutePlan,
} from './route';
import { fixtureBuildingsJson, fixtureNavGraphJson } from './test-fixtures';
import type { PathPoint } from './astar';

const graph = loadNavGraph(fixtureNavGraphJson).data;
const buildings = parseBuildings(fixtureBuildingsJson).data;
const vari = buildings.find((b) => b.id === 'vari-hall')!;
const lassonde = buildings.find((b) => b.id === 'lassonde')!;
const landmark = makeLandmarkLookup(buildings);
const variMain: RouteDestination = { ...vari, entrances: [vari.entrances[0]!] };
const lengthOnly = { kindCost: { steps: 1, road: 1 } }; // cost == length

function ok(r: ReturnType<typeof planRoute>): RoutePlan {
  if (!r.ok) throw new Error(`expected a route, got ${r.reason}`);
  return r;
}

describe('geometry helpers', () => {
  it('bearing: 0 = north (-z), 90 = east (+x)', () => {
    expect(bearingOf(0, -1)).toBeCloseTo(0);
    expect(bearingOf(1, 0)).toBeCloseTo(90);
    expect(bearingOf(0, 1)).toBeCloseTo(180);
    expect(bearingOf(-1, 0)).toBeCloseTo(270);
    expect(cardinalOf(0)).toBe('north');
    expect(cardinalOf(135)).toBe('south-east');
    expect(cardinalOf(359)).toBe('north');
  });

  it('turnAngle is signed (right positive) and wraps', () => {
    expect(turnAngle(90, 180)).toBe(90); // east -> south = right
    expect(turnAngle(90, 0)).toBe(-90); // east -> north = left
    expect(turnAngle(350, 10)).toBe(20);
    expect(turnAngle(10, 350)).toBe(-20);
    expect(Math.abs(turnAngle(0, 180))).toBe(180);
  });

  it('classifyTurn applies thresholds', () => {
    expect(classifyTurn(10)).toBe('straight');
    expect(classifyTurn(-24.9)).toBe('straight');
    expect(classifyTurn(25)).toBe('slight');
    expect(classifyTurn(-59)).toBe('slight');
    expect(classifyTurn(60)).toBe('turn');
    expect(classifyTurn(-90)).toBe('turn');
    expect(classifyTurn(120)).toBe('sharp');
    expect(classifyTurn(170)).toBe('sharp');
    expect(classifyTurn(30, { slight: 40 })).toBe('straight');
  });
});

describe('simplifyPolyline', () => {
  it('merges collinear points and keeps real corners', () => {
    const pts: PathPoint[] = [
      [0, 0],
      [10, 0],
      [20, 0.1],
      [30, 0],
      [30, 10],
      [30, 20],
    ];
    const out = simplifyPolyline(pts, Array(5).fill('footway'), 0.5);
    expect(out.points).toEqual([
      [0, 0],
      [30, 0],
      [30, 20],
    ]);
    expect(out.kinds).toEqual(['footway', 'footway']);
  });

  it('keeps points where the segment kind changes', () => {
    const pts: PathPoint[] = [
      [0, 0],
      [10, 0],
      [20, 0],
      [30, 0],
    ];
    const out = simplifyPolyline(pts, ['footway', 'steps', 'steps'], 0.5);
    expect(out.points).toEqual([
      [0, 0],
      [10, 0],
      [30, 0],
    ]);
    expect(out.kinds).toEqual(['footway', 'steps']);
  });

  it('passes tiny inputs through', () => {
    expect(
      simplifyPolyline(
        [
          [0, 0],
          [1, 1],
        ],
        ['footway'],
      ).points,
    ).toHaveLength(2);
    expect(simplifyPolyline([[0, 0]], []).points).toHaveLength(1);
  });
});

describe('buildSteps', () => {
  const kinds = (n: number) => Array<string>(n).fill('footway');

  it('merges a rounded corner into a single turn', () => {
    // heading east then curving south in three 30-degree vertices, 3 m apart -> one "right"
    const pts: PathPoint[] = [
      [0, 0],
      [50, 0],
      [53, 1.5],
      [54.5, 4.5],
      [54.5, 7.5],
      [54.5, 60],
    ];
    const steps = buildSteps(pts, kinds(5), 'X');
    expect(steps.map((s) => s.kind)).toEqual(['depart', 'right', 'arrive']);
    expect(steps[1]!.distance).toBeGreaterThan(49);
  });

  it('does not merge opposite-direction turns (S-bend) and ignores gentle bends', () => {
    const sbend: PathPoint[] = [
      [0, 0],
      [50, 0],
      [50, -10],
      [100, -10],
      [150, -10],
    ];
    expect(buildSteps(sbend, kinds(4), 'X').map((s) => s.kind)).toEqual([
      'depart',
      'left',
      'right',
      'arrive',
    ]);
    const gentle: PathPoint[] = [
      [0, 0],
      [50, 0],
      [100, 10],
      [150, 10],
    ]; // ~11 degree bends
    expect(buildSteps(gentle, kinds(3), 'X').map((s) => s.kind)).toEqual(['depart', 'arrive']);
  });

  it('classifies slight / turn / sharp and orders distances', () => {
    const pts: PathPoint[] = [
      [0, 0],
      [100, 0],
      [180, 40],
      [180, 140],
      [120, 100],
    ];
    // east; +26.6deg right (slight); then +63 right (turn); then +124 right (sharp)
    const steps = buildSteps(pts, kinds(4), 'Dest');
    expect(steps.map((s) => s.kind)).toEqual([
      'depart',
      'slight-right',
      'right',
      'sharp-right',
      'arrive',
    ]);
    expect(steps[1]!.distance).toBeCloseTo(100);
    expect(steps[1]!.distanceFromStart).toBeCloseTo(100);
    expect(steps.at(-1)!.text).toBe('Arrive at Dest');
    expect(steps[1]!.text).toBe('Bear right');
  });

  it('skips turns right next to the start or arrival', () => {
    const pts: PathPoint[] = [
      [0, 0],
      [2, 0],
      [2, 50],
      [50, 50],
      [50, 52],
    ];
    // the right turn 2 m from the start and the one 2 m from the end are dropped; the middle left stays
    expect(buildSteps(pts, kinds(4), 'X').map((s) => s.kind)).toEqual(['depart', 'left', 'arrive']);
  });

  it('adds landmark text from the lookup, and steps/crossing maneuvers', () => {
    const pts: PathPoint[] = [
      [0, 0],
      [100, 0],
      [100, 50],
      [100, 100],
    ];
    const steps = buildSteps(pts, ['footway', 'steps', 'crossing'], 'X', {
      landmark: (x, z) => (x === 100 && z === 0 ? 'Vari Hall' : null),
    });
    expect(steps.map((s) => s.kind)).toEqual(['depart', 'right', 'steps', 'crossing', 'arrive']);
    expect(steps[1]!.text).toBe('Turn right near Vari Hall');
    expect(steps[1]!.landmark).toBe('Vari Hall');
    expect(steps[2]!.text).toBe('Take the steps'); // same landmark as the previous step: not repeated
    expect(steps[2]!.distance).toBe(0);
    expect(steps[3]!.text).toBe('Cross the road');
    expect(steps[0]!.text).toBe('Head east');
  });

  it('degenerate single-point route yields just an arrival', () => {
    expect(buildSteps([[5, 5]], [], 'X').map((s) => s.kind)).toEqual(['arrive']);
  });
});

describe('makeLandmarkLookup', () => {
  it('returns the nearest building by footprint, or nothing beyond maxDistance', () => {
    expect(landmark(100, 140)).toBe('Vari Hall'); // inside
    expect(landmark(100, 100)).toBe('Vari Hall'); // 20 m away
    expect(landmark(0, 0)).toBe('Scott Library');
    expect(landmark(1000, 1000)).toBeUndefined();
    expect(makeLandmarkLookup(buildings, { exclude: ['vari-hall'] })(100, 140)).not.toBe(
      'Vari Hall',
    );
    expect(makeLandmarkLookup(buildings, { maxDistance: 5 })(100, 100)).toBeUndefined();
  });

  const sq = (x: number, z: number, s: number): [number, number][] => [
    [x, z],
    [x + s, z],
    [x + s, z + s],
    [x, z + s],
  ];
  const mk = (id: string, name: string, outline: [number, number][], type = 'university') =>
    parseBuildings([
      {
        id,
        name,
        outline,
        buildingType: type,
        entrances: [],
        centroid: [outline[0]![0] + 10, outline[0]![1] + 10],
      },
    ]).data[0]!;

  it('never uses unnamed buildings (name falls back to the OSM id) as landmarks', () => {
    const unnamed = parseBuildings([
      { id: 'w839671214', outline: sq(0, 0, 40), buildingType: 'university', centroid: [20, 20] },
      { id: 'r42.1', outline: sq(0, 50, 40), buildingType: 'yes', centroid: [20, 70] },
    ]).data;
    expect(unnamed[0]!.name).toBe('w839671214'); // what the loader does
    expect(hasLandmarkName(unnamed[0]!)).toBe(false);
    expect(hasLandmarkName(unnamed[1]!)).toBe(false);
    const lookup = makeLandmarkLookup(unnamed);
    expect(lookup(20, 20)).toBeUndefined();
    const pts: PathPoint[] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const steps = buildSteps(pts, ['footway', 'footway'], 'X', {
      landmark: makeLandmarkLookup(unnamed, { maxDistance: 500 }),
    });
    expect(steps.map((s) => s.text)).toEqual(['Head east', 'Turn right', 'Arrive at X']);
    expect(steps.every((s) => !/\b[wr]\d+/.test(s.text))).toBe(true);
  });

  it('ignores unnamed buildings even when they are the closest', () => {
    const near = parseBuildings([
      { id: 'w1', outline: sq(0, 0, 30), buildingType: 'yes', centroid: [15, 15] },
    ]).data;
    const far = mk('far', 'Far Hall', sq(40, 0, 30));
    expect(makeLandmarkLookup([...near, far])(15, 15)).toBe('Far Hall');
  });

  it('prefers a larger building over a slightly closer small one', () => {
    const small = mk('s', 'Kiosk Annex', sq(0, 0, 8)); // 64 m²
    const big = mk('b', 'Big Hall', sq(0, 30, 80)); // 6400 m², 20 m away from (4, 10)
    const lookup = makeLandmarkLookup([small, big]);
    expect(lookup(4, 14)).toBe('Big Hall'); // small is 6 m away, big is 16 m away
    expect(lookup(4, 4)).toBe('Kiosk Annex'); // inside the small one
  });

  it('skips tiny footprints and minor building types', () => {
    const shed = mk('shed', 'Tool Shed', sq(0, 0, 5)); // 25 m²
    const shelter = mk('bus', 'Bus Shelter', sq(0, 0, 20), 'shelter');
    expect(makeLandmarkLookup([shed, shelter])(2, 2)).toBeUndefined();
  });

  it('falls back to the next best name when asked to avoid one', () => {
    const a = mk('a', 'Alpha Hall', sq(0, 0, 40));
    const b = mk('b', 'Beta Hall', sq(0, 60, 40));
    const lookup = makeLandmarkLookup([a, b]);
    expect(lookup(20, 20)).toBe('Alpha Hall');
    expect(lookup(20, 20, new Set(['Alpha Hall']))).toBe('Beta Hall');
    expect(lookup(20, 20, new Set(['Alpha Hall', 'Beta Hall']))).toBeUndefined();
  });

  it('does not name the destination or repeat the previous landmark in the steps', () => {
    const dest = mk('d', 'Dest Hall', sq(90, 90, 40));
    const other = mk('o', 'Other Hall', sq(60, 20, 40));
    const lookup = makeLandmarkLookup([dest, other], { maxDistance: 200 });
    const pts: PathPoint[] = [
      [0, 0],
      [100, 0],
      [100, 60],
      [160, 60],
    ];
    const steps = buildSteps(pts, ['footway', 'footway', 'footway'], 'Dest Hall', {
      landmark: lookup,
    });
    expect(steps.some((s) => s.landmark === 'Dest Hall')).toBe(false);
    const names = steps.map((s) => s.landmark);
    for (let i = 1; i < names.length; i++) if (names[i]) expect(names[i]).not.toBe(names[i - 1]);
    // a custom lookup that ignores `avoid` is still filtered
    const naive = buildSteps(pts, ['footway', 'footway', 'footway'], 'Dest Hall', {
      landmark: () => 'Dest Hall',
    });
    expect(naive.every((s) => s.landmark === undefined)).toBe(true);
  });

  it('does not repeat the origin landmark on later steps', () => {
    const o = mk('o', 'Origin Hall', sq(-20, -20, 60));
    const e = mk('e', 'Elsewhere Hall', sq(120, 0, 60));
    const lookup = makeLandmarkLookup([o, e], { maxDistance: 300 });
    const pts: PathPoint[] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const steps = buildSteps(pts, ['footway', 'footway'], 'Z', { landmark: lookup });
    expect(steps[0]!.landmark).toBe('Origin Hall');
    expect(steps[1]!.landmark).not.toBe('Origin Hall');
  });
});

describe('planRoute', () => {
  it('routes to the nearest entrance, mid-edge start, with time and steps', () => {
    // Only the nearest path as the start (a second one 6 m away would make this 8 m shorter).
    const r = ok(
      planRoute(graph, { x: 10, z: -5 }, vari, { landmark, ...lengthOnly, startAlternatives: 0 }),
    );
    expect(r.entrance.index).toBe(0);
    expect(r.entrance).toMatchObject({ x: 100, z: 118, type: 'main', fallback: false });
    // 5 (access) + 10 (to A) + 141.42 (steps) + 18 (access to entrance)
    expect(r.length).toBeCloseTo(174.42, 1);
    expect(r.stepsLength).toBeCloseTo(141.42, 1);
    expect(r.stepFree).toBe(false);
    expect(r.duration).toBeCloseTo((33 + 141.42 * 1.2) / 1.35, 1);
    expect(r.polyline[0]).toEqual([10, -5, 10]);
    expect(r.polyline.at(-1)).toEqual([100, 118, 12]);
    expect(r.segmentKinds).toContain('steps');
    expect(r.segmentKinds[0]).toBe('access');
    expect(r.polyline).toHaveLength(r.segmentKinds.length + 1);
    expect(r.steps.at(-1)!.kind).toBe('arrive');
    expect(r.steps.at(-1)!.distanceFromStart).toBeCloseTo(
      r.polyline
        .slice(1)
        .reduce((s, p, i) => s + Math.hypot(p[0] - r.polyline[i]![0], p[1] - r.polyline[i]![1]), 0),
    );
  });

  it('avoidSteps gives a step-free route (longer) with turn-by-turn and landmarks', () => {
    const r = ok(planRoute(graph, { x: 5, z: 0 }, variMain, { avoidSteps: true, landmark }));
    expect(r.stepFree).toBe(true);
    expect(r.segmentKinds).not.toContain('steps');
    expect(r.length).toBeCloseTo(5 + 100 + 100 + 18, 1);
    expect(r.steps.map((s) => s.kind)).toEqual(['depart', 'left', 'left', 'right', 'arrive']);
    expect(r.steps[0]!.text).toBe('Head west from Scott Library');
    expect(r.steps[3]!.text).toBe('Turn right'); // Vari Hall is the destination: not used as a landmark
    expect(r.steps[1]!.distance).toBeCloseTo(5);
    expect(r.steps[2]!.distance).toBeCloseTo(100);
    // simplified: start, A, D, E, entrance
    expect(r.polyline).toHaveLength(5);
  });

  it('adds a crossing instruction', () => {
    const r = ok(planRoute(graph, { x: 190, z: 0 }, lassonde, { landmark }));
    expect(r.steps.map((s) => s.kind)).toEqual(['depart', 'right', 'crossing', 'arrive']);
    expect(r.steps[2]!.distance).toBe(0);
  });

  it('picks the entrance with the shortest actual path', () => {
    const both = ok(planRoute(graph, { x: 5, z: 0 }, vari, lengthOnly));
    const lengths = vari.entrances.map((e, i) => {
      const single: RouteDestination = { ...vari, entrances: [e] };
      return { i, len: ok(planRoute(graph, { x: 5, z: 0 }, single, lengthOnly)).length };
    });
    const best = lengths.reduce((a, b) => (b.len < a.len ? b : a));
    expect(both.length).toBeCloseTo(best.len, 6);
    expect(both.entrance.index).toBe(best.i);
    expect(lengths[0]!.len).not.toBeCloseTo(lengths[1]!.len);
  });

  it('handles start and entrance on the same edge (straight along it)', () => {
    const dest: RouteDestination = {
      name: 'Kiosk',
      centroid: { x: 60, z: -10 },
      entrances: [{ x: 60, z: -3 }],
    };
    const r = ok(planRoute(graph, { x: 10, z: 0 }, dest));
    expect(r.length).toBeCloseTo(53);
    expect(r.polyline.map((p) => [p[0], p[1]])).toEqual([
      [10, 0],
      [60, 0],
      [60, -3],
    ]);
    expect(r.steps.map((s) => s.kind)).toEqual(['depart', 'arrive']); // 3 m turn is suppressed
  });

  it('falls back to the centroid when a building has no entrances', () => {
    const r = ok(planRoute(graph, { x: 5, z: 0 }, { ...vari, entrances: [] }));
    expect(r.entrance).toMatchObject({ fallback: true, x: 100, z: 140 });
  });

  it('is already there: tiny route', () => {
    const dest: RouteDestination = {
      name: 'Here',
      centroid: { x: 50, z: 0 },
      entrances: [{ x: 50, z: 0 }],
    };
    const r = ok(planRoute(graph, { x: 50, z: 0 }, dest));
    expect(r.length).toBe(0);
    expect(r.steps.map((s) => s.kind)).toEqual(['arrive']);
  });

  it('fails gracefully', () => {
    const far = planRoute(graph, { x: 5000, z: 5000 }, vari);
    expect(far).toMatchObject({ ok: false, reason: 'start-not-near-network' });

    const island: RouteDestination = {
      name: 'Island',
      centroid: { x: 525, z: 505 },
      entrances: [{ x: 525, z: 505 }],
    };
    // Snapping ignores the disconnected island by default, so the entrance has nothing to attach to...
    expect(planRoute(graph, { x: 5, z: 0 }, island)).toMatchObject({
      ok: false,
      reason: 'destination-not-near-network',
    });
    // ...and with the restriction off there is simply no path.
    expect(
      planRoute(graph, { x: 5, z: 0 }, island, {
        restrictToLargestComponent: false,
        maxSnapDistance: 1000,
      }),
    ).toMatchObject({ ok: false, reason: 'no-path' });
  });

  it('respects a step-free-only network', () => {
    const { data } = loadNavGraph({
      nodes: [
        { id: 'a', x: 0, z: 0 },
        { id: 'b', x: 50, z: 0 },
      ],
      edges: [{ a: 'a', b: 'b', kind: 'steps' }],
    });
    const dest: RouteDestination = {
      name: 'B',
      centroid: { x: 50, z: 0 },
      entrances: [{ x: 50, z: 0 }],
    };
    expect(ok(planRoute(data, { x: 0, z: 0 }, dest)).length).toBe(50);
    expect(planRoute(data, { x: 0, z: 0 }, dest, { avoidSteps: true }).ok).toBe(false);
  });

  it('options change speed and steps penalty', () => {
    const a = ok(planRoute(graph, { x: 5, z: 0 }, vari, { avoidSteps: true }));
    const b = ok(planRoute(graph, { x: 5, z: 0 }, vari, { avoidSteps: true, walkSpeed: 2.7 }));
    expect(b.duration).toBeCloseTo(a.duration / 2);
  });
});

describe('step-free snapping', () => {
  // A stub (s0-s1) joined to the main network only by steps; the start is right next to the stub.
  const graph = buildNavGraph({
    nodes: [
      { id: 's0', x: 0, z: 0 },
      { id: 's1', x: 10, z: 0 },
      { id: 'm0', x: 10, z: 20 },
      { id: 'm1', x: 60, z: 20 },
    ],
    edges: [
      { a: 's0', b: 's1', length: 10, kind: 'footway', stepFree: true },
      { a: 's1', b: 'm0', length: 20, kind: 'steps', stepFree: false },
      { a: 'm0', b: 'm1', length: 50, kind: 'footway', stepFree: true },
    ],
  });
  const dest = { name: 'D', centroid: { x: 60, z: 20 }, entrances: [{ x: 60, z: 20 }] };

  it('uses the stub with steps allowed', () => {
    const r = planRoute(graph, { x: 5, z: 1 }, dest);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.stepsLength).toBeGreaterThan(0);
  });

  it('snaps a start enclosed by steps onto the connected step-free network', () => {
    const r = planRoute(graph, { x: 5, z: 1 }, dest, { avoidSteps: true });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.stepsLength).toBe(0);
  });
});
