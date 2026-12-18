/**
 * Walkability QA on the REAL campus data: every route between every pair of coded buildings must stay
 * outside the solid building footprints the 3D world collides with (NAV-01: routes used to run
 * through walls, so the player got stuck), and must not detour wildly.
 *
 * `npx vitest run src/core/routeWalkable.test.ts` prints the worst routes.
 */
import buildingsRaw from '../../public/data/buildings.json?raw';
import navgraphRaw from '../../public/data/navgraph.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseBuildings } from './data';
import type { Building } from './data';
import { loadNavGraph } from './navgraph';
import type { NavGraph } from './navgraph';
import { planRoute, routableEntrances } from './route';
import { insideLength, realSolids } from './realCampus.testutil';
import type { SolidIndex } from './walkable';

let graph: NavGraph;
let coded: Building[];
let solids: SolidIndex;

beforeAll(async () => {
  solids = await realSolids();
  graph = loadNavGraph(JSON.parse(navgraphRaw)).data;
  coded = parseBuildings(JSON.parse(buildingsRaw)).data.filter((b) => b.code);
}, 180_000);

interface Row {
  from: string;
  to: string;
  inside: number;
  length: number;
  crow: number;
}

describe('routes are walkable in the 3D world (real data)', { timeout: 180_000 }, () => {
  it('every door used by routing is outside the walls (on the walkable side)', () => {
    const bad: string[] = [];
    for (const b of coded) {
      for (const e of routableEntrances(b.entrances)) {
        if (solids.depth(e.x, e.z) > 1) bad.push(`${b.code} (${e.x}, ${e.z})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it(
    'no route between coded buildings runs through a solid footprint',
    { timeout: 300_000 },
    () => {
      const rows: Row[] = [];
      let failures = 0;
      const through: Row[] = [];
      const clearLeg = (ax: number, az: number, bx: number, bz: number) =>
        solids.insideLength(ax, az, bx, bz, 0.3) === 0;
      for (const a of coded) {
        const starts = routableEntrances(a.entrances);
        for (const b of coded) {
          if (a === b) continue;
          const crow = Math.min(
            ...starts.flatMap((s) =>
              routableEntrances(b.entrances).map((e) => Math.hypot(e.x - s.x, e.z - s.z)),
            ),
          );
          for (const avoidSteps of [false, true]) {
            // Every door of `a` is checked for walls; the shortest one counts for the detour.
            let best: Row | null = null;
            for (const start of starts) {
              const r = planRoute(graph, start, b, { avoidSteps, clearLeg });
              if (!r.ok) continue;
              // A step-free walker at a door only reached by steps has no clear way out (the
              // router falls back to the nearest path); not a real start for that trip.
              const p1 = r.polyline[1] ?? r.polyline[0]!;
              if (avoidSteps && !clearLeg(start.x, start.z, p1[0], p1[1])) continue;
              const row = {
                from: a.code!,
                to: b.code!,
                inside: insideLength(r, solids),
                length: r.length,
                crow,
              };
              if (row.inside > 0.5) through.push(row);
              if (!best || row.length < best.length) best = row;
            }
            if (best) rows.push(best);
            else if (!avoidSteps) failures++;
          }
        }
      }
      const worst = [...rows].sort((p, q) => q.inside - p.inside).slice(0, 5);
      const worstRatio = [...rows]
        .filter((r) => r.crow > 60)
        .sort((p, q) => q.length / q.crow - p.length / p.crow)
        .slice(0, 5);
      const far = rows.filter((r) => r.crow > 60);
      const q = (f: number) =>
        [...far].map((r) => r.length / r.crow).sort((x, y) => x - y)[
          Math.floor(f * (far.length - 1))
        ]!;
      console.log(
        `detour ratio p50 ${q(0.5).toFixed(2)} p90 ${q(0.9).toFixed(2)} p99 ${q(0.99).toFixed(2)} max ${q(1).toFixed(2)}; >3: ${far.filter((r) => r.length / r.crow > 3).length}/${far.length}; >2: ${far.filter((r) => r.length / r.crow > 2).length}`,
      );
      console.log(
        `${rows.length} routes; through walls: ${through.length}; worst inside:`,
        worst.map((r) => `${r.from}->${r.to} ${r.inside.toFixed(1)} m`).join(', '),
        '\nworst detours:',
        worstRatio
          .map((r) => `${r.from}->${r.to} ${r.length.toFixed(0)}/${r.crow.toFixed(0)} m`)
          .join(', '),
      );
      expect(failures, 'routes not found').toBe(0);
      expect(through.map((r) => `${r.from}->${r.to} ${r.inside.toFixed(1)} m`)).toEqual([]);
      // The world's central complex (Vari Hall, Ross, Central Square, Student Centre, canopies) is
      // solid, so some doors are a real walk around it. Measured 2026-12-18 with the Vari Hall north
      // link and the open archways (Founders, Goldfarb): p50 1.34, p90 1.60, p99 2.37, max 4.14
      // (was p90 1.68, p99 2.82, max 7.98 before).
      expect(q(0.9), 'p90 detour ratio').toBeLessThanOrEqual(1.9);
      expect(q(0.99), 'p99 detour ratio').toBeLessThanOrEqual(3);
      expect(q(1), 'worst detour ratio').toBeLessThanOrEqual(5);
      // Vanier -> Founders goes through the Founders archway (was 598-615 m round the block).
      const vcfc = rows.filter((r) => r.from === 'VC' && r.to === 'FC');
      expect(vcfc.length).toBeGreaterThan(0);
      for (const r of vcfc) expect(r.length / r.crow, 'VC->FC').toBeLessThan(3.5);
    },
  );
});
