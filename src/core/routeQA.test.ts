/**
 * Route QA on the REAL campus data (public/data): plans routes between well-known buildings and checks
 * that they look like walks a person would take (found, not much longer than the crow flies, no long
 * stretches along roads, step-free routes exist between the main academic buildings, fast to plan).
 *
 * `npx vitest run src/core/routeQA.test.ts` prints the table (set VITE_QA_TABLE=1 for a markdown version).
 */
import buildingsRaw from '../../public/data/buildings.json?raw';
import navgraphRaw from '../../public/data/navgraph.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseBuildings } from './data';
import type { Building } from './data';
import { loadNavGraph } from './navgraph';
import type { NavGraph } from './navgraph';
import { makeLandmarkLookup, planRoute } from './route';
import type { LandmarkLookup, RoutePlan } from './route';

/**
 * Planning-time budget per route (best of 3). Wall-clock is flaky under load, so the default is a generous
 * guard against order-of-magnitude regressions; `VITE_BENCH=1` restores the strict 50 ms budget.
 */
const PLAN_BUDGET_MS = import.meta.env.VITE_BENCH === '1' ? 50 : 1000;

let graph: NavGraph;
let buildings: Building[];
let landmark: LandmarkLookup;

/** OSM ids (stable) of the buildings used below. Several names exist twice (e.g. the stations). */
const B = {
  VH: 'r11524916', // Vari Hall
  SCOTT: 'w29003851',
  ROSS: 'w839466831',
  BERGERON: 'w239605501',
  LASSONDE: 'w29003909',
  CURTIS: 'w29003786',
  LANES: 'w144346950',
  STUDENT_CENTRE: 'w29003676', // First Student Centre
  ACE: 'w157967627',
  ACW: 'w157967629',
  DB: 'w29003554',
  SCHULICH: 'w534798733', // Seymour Schulich Building
  OSGOODE: 'w15398936', // Ignat Kaneff Building (Osgoode)
  TAIT: 'w29004211',
  STADIUM: 'r9095761', // Sobeys Stadium
  WINTERS: 'r8975902',
  STEACIE: 'w29003925',
  STONG: 'w182214986',
  CSQ: 'r11530290', // Central Square
  YORK_STATION: 'w560848934',
  PIONEER_STATION: 'w687743202',
  LIFE_SCIENCES: 'w96005349',
  PETRIE: 'w29003993',
  HNES: 'w29004532',
  KINSMEN: 'w66980132',
  SECOND_STUDENT_CENTRE: 'w611977369',
} as const;
type Key = keyof typeof B;

/** [from, to] pairs. */
const PAIRS: [Key, Key][] = [
  ['YORK_STATION', 'VH'],
  ['YORK_STATION', 'SCOTT'],
  ['YORK_STATION', 'LASSONDE'],
  ['PIONEER_STATION', 'STONG'],
  ['PIONEER_STATION', 'YORK_STATION'],
  ['VH', 'ROSS'],
  ['VH', 'OSGOODE'],
  ['VH', 'WINTERS'],
  ['SCOTT', 'BERGERON'],
  ['LASSONDE', 'CURTIS'],
  ['CURTIS', 'LANES'],
  ['LANES', 'STUDENT_CENTRE'],
  ['ACE', 'ACW'],
  ['ACE', 'CURTIS'],
  ['DB', 'SCHULICH'],
  ['TAIT', 'STADIUM'],
  ['STADIUM', 'SCHULICH'],
  ['WINTERS', 'STEACIE'],
  ['STONG', 'CSQ'],
  ['CSQ', 'ROSS'],
  ['BERGERON', 'LASSONDE'],
  ['STEACIE', 'LIFE_SCIENCES'],
  ['STUDENT_CENTRE', 'LASSONDE'],
  ['PETRIE', 'HNES'],
  ['KINSMEN', 'SECOND_STUDENT_CENTRE'],
];

/** Main academic buildings: step-free routes must exist between all of these. */
const ACADEMIC: Key[] = [
  'VH',
  'SCOTT',
  'ROSS',
  'BERGERON',
  'LASSONDE',
  'CURTIS',
  'LANES',
  'STUDENT_CENTRE',
  'DB',
  'SCHULICH',
  'STEACIE',
  'CSQ',
  'LIFE_SCIENCES',
  'PETRIE',
  'HNES',
  'ACE',
  'ACW',
];

const byId = (id: string): Building => {
  const b = buildings.find((x) => x.id === id);
  if (!b) throw new Error(`building ${id} not found in buildings.json`);
  return b;
};

/** The real doors of a building (all of them when none is surveyed). */
function doors(x: Building): { x: number; z: number }[] {
  const r = x.entrances.filter((e) => !e.synthetic);
  return (r.length > 0 ? r : x.entrances).map((e) => ({ x: e.x, z: e.z }));
}

interface Row {
  from: string;
  to: string;
  length: number;
  crow: number;
  ratio: number;
  ms: number;
  steps: number;
  maxRoad: number;
  roadTotal: number;
  access: number;
  plan: RoutePlan;
}

/** Longest contiguous run of `road` segments, and the total road length (m). */
function roadStats(plan: RoutePlan): { maxRun: number; total: number } {
  let run = 0;
  let maxRun = 0;
  let total = 0;
  plan.segmentKinds.forEach((k, i) => {
    const a = plan.polyline[i]!;
    const b = plan.polyline[i + 1]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (k === 'road') {
      run += d;
      total += d;
      maxRun = Math.max(maxRun, run);
    } else {
      run = 0;
    }
  });
  return { maxRun, total };
}

/** Length (m) of the off-network ("access") legs: straight lines from a door to the nearest path. */
function accessLength(p: RoutePlan): number {
  let total = 0;
  p.segmentKinds.forEach((k, i) => {
    if (k !== 'access') return;
    const a = p.polyline[i]!;
    const b = p.polyline[i + 1]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  return total;
}

/**
 * Plans from building `from` to `to`. The walker leaves by the door of `from` that gives the shortest
 * route (a person picks the sensible door); the route itself is the app's own choice of entrance.
 */
const planCache = new Map<string, Row | null>();

/** Memoised `computePlan`: the same pair is planned once per file however many tests ask for it. */
function plan(from: Key, to: Key, avoidSteps: boolean, timed = false): Row | null {
  const key = `${from}>${to}>${avoidSteps ? 1 : 0}>${timed ? 1 : 0}`;
  if (!planCache.has(key)) planCache.set(key, computePlan(from, to, avoidSteps, timed));
  return planCache.get(key)!;
}

function computePlan(from: Key, to: Key, avoidSteps: boolean, timed: boolean): Row | null {
  const a = byId(B[from]);
  const b = byId(B[to]);
  let best: { start: { x: number; z: number }; r: RoutePlan } | null = null;
  for (const start of doors(a)) {
    const r = planRoute(graph, start, b, { avoidSteps, landmark });
    if (r.ok && (!best || r.length < best.r.length)) best = { start, r };
  }
  if (!best) return null;
  const { start, r } = best;
  // Timing is only asserted for the PAIRS tests (and logged in the table), so the re-plans are only done
  // for those; the 17x16 step-free matrix plans each route once. Best of 3: a busy machine or a GC
  // pause is not a slow router.
  let ms = NaN;
  if (timed) {
    ms = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      planRoute(graph, start, b, { avoidSteps, landmark });
      ms = Math.min(ms, performance.now() - t0);
    }
  }
  const crow = Math.hypot(r.entrance.x - start.x, r.entrance.z - start.z);
  const road = roadStats(r);
  return {
    from: a.name,
    to: b.name,
    length: r.length,
    crow,
    ratio: crow > 1 ? r.length / crow : 1,
    ms,
    steps: r.steps.length,
    maxRoad: road.maxRun,
    roadTotal: road.total,
    access: accessLength(r),
    plan: r,
  };
}

beforeAll(() => {
  graph = loadNavGraph(JSON.parse(navgraphRaw)).data;
  buildings = parseBuildings(JSON.parse(buildingsRaw)).data;
  landmark = makeLandmarkLookup(buildings);
  // JIT warm-up so the timing assertions measure planning, not first-call compilation.
  computePlan('VH', 'SCOTT', false, true);
  computePlan('VH', 'SCOTT', false, true);
}, 180_000);

describe('route QA on the real campus data', { timeout: 180_000 }, () => {
  it('resolves every building used here', () => {
    for (const id of Object.values(B)) expect(() => byId(id)).not.toThrow();
  });

  for (const [from, to] of PAIRS) {
    it(`${from} -> ${to}`, () => {
      const row = plan(from, to, false, true);
      expect(row, 'route found').not.toBeNull();
      expect(row!.ratio).toBeGreaterThanOrEqual(1.0 - 1e-6);
      // 2.3: walls are solid (no indoor shortcuts), e.g. York Lanes -> Student Centre walks round the mall.
      expect(row!.ratio).toBeLessThanOrEqual(2.3);
      expect(row!.maxRoad, 'longest stretch along a road (m)').toBeLessThanOrEqual(150);
      expect(row!.access, 'straight-line legs off the network (m)').toBeLessThanOrEqual(40);
      expect(row!.ms, 'planning time (ms)').toBeLessThan(PLAN_BUDGET_MS);
      expect(row!.plan.steps.at(-1)!.kind).toBe('arrive');
    });
  }

  it('finds step-free routes between the main academic buildings', { timeout: 120_000 }, () => {
    const missing: string[] = [];
    for (let i = 0; i < ACADEMIC.length; i++) {
      for (let j = 0; j < ACADEMIC.length; j++) {
        if (i === j) continue;
        const row = plan(ACADEMIC[i]!, ACADEMIC[j]!, true);
        if (!row) missing.push(`${ACADEMIC[i]} -> ${ACADEMIC[j]}`);
        else {
          expect(row.plan.stepsLength).toBe(0);
          expect(row.access, `${ACADEMIC[i]} -> ${ACADEMIC[j]} off-path (m)`).toBeLessThanOrEqual(
            40,
          );
        }
      }
    }
    expect(missing).toEqual([]);
  });

  describe('navigation data follow-ups (data-pipeline/overrides.json)', () => {
    it('Central Square -> Ross no longer detours (missing plaza link added)', () => {
      const row = plan('CSQ', 'ROSS', false)!;
      expect(row.ratio).toBeLessThanOrEqual(1.4); // was 1.88 (66 m)
      expect(row.length).toBeLessThanOrEqual(55);
    });

    it("Vari Hall's south door is joined to the network next to Ross's east door", () => {
      const vari = byId(B.VH).entrances.find((e) => Math.hypot(e.x + 134.61, e.z - 115) < 0.5);
      expect(vari, 'Vari south door (-134.6, 115.0) exists').toBeDefined();
      const r = planRoute(graph, { x: vari!.x, z: vari!.z }, byId(B.ROSS), { landmark });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.length).toBeLessThanOrEqual(40); // was ~220 m: the door's path only met the network 87 m south
    });

    it('Scott -> Bergeron uses the mapped step crossing, not a long loop', () => {
      // The direct line crosses a mapped garden bed (leisure=garden); the only bed-free crossing is the
      // mapped steps ~9 m south, so about 48 m (ratio 1.9 on a 25 m crow) is genuine, not a missing link.
      const row = plan('SCOTT', 'BERGERON', false)!;
      expect(row.length).toBeLessThanOrEqual(50);
    });

    it('buildings with a path ending at their wall have real (non-synthetic) entrances', () => {
      for (const id of ['w1444061802' /* Calumet College */, 'w29004314' /* Central Utilities */]) {
        const b = byId(id);
        expect(b.entrances.length).toBeGreaterThan(0);
        expect(
          b.entrances.some((e) => !e.synthetic),
          b.name,
        ).toBe(true);
      }
    });
  });

  it('prints the table', () => {
    const rows = PAIRS.map(([a, b]) => plan(a, b, false, true)).filter((r): r is Row => r !== null);
    const md = import.meta.env.VITE_QA_TABLE === '1';
    const f = (n: number, d = 0) => n.toFixed(d);
    const lines: string[] = [];
    if (md) {
      lines.push(
        '| From | To | Length (m) | Crow (m) | Ratio | Time (ms) | Turns | Road run (m) | Off-path (m) |',
      );
      lines.push('|---|---|--:|--:|--:|--:|--:|--:|--:|');
    }
    for (const r of rows) {
      lines.push(
        md
          ? `| ${r.from} | ${r.to} | ${f(r.length)} | ${f(r.crow)} | ${f(r.ratio, 2)} | ${f(r.ms, 1)} | ${r.steps} | ${f(r.maxRoad)} | ${f(r.access)} |`
          : `${r.from.padEnd(34)} -> ${r.to.padEnd(34)} ${f(r.length).padStart(5)} m  crow ${f(r.crow).padStart(5)}  x${f(r.ratio, 2)}  ${f(r.ms, 1).padStart(5)} ms  ${String(r.steps).padStart(2)} steps  road ${f(r.maxRoad)}/${f(r.roadTotal)}  off-path ${f(r.access)}`,
      );
    }
    console.log('\n' + lines.join('\n'));
    expect(rows.length).toBe(PAIRS.length);
  });
});
