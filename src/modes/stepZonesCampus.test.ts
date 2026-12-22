/**
 * The bikes-and-stairs rule on the REAL campus data: ride along the step-free routes between coded
 * buildings, and onto every staircase.
 */
import buildingsRaw from '../../public/data/buildings.json?raw';
import navgraphRaw from '../../public/data/navgraph.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseBuildings } from '../core/data';
import type { Building } from '../core/data';
import { loadNavGraph } from '../core/navgraph';
import type { NavGraph } from '../core/navgraph';
import { planRoute, routableEntrances } from '../core/route';
import { STEPS_KIND, stairsAhead } from './stepZones';

let graph: NavGraph;
let coded: Building[];

beforeAll(() => {
  graph = loadNavGraph(JSON.parse(navgraphRaw)).data;
  coded = parseBuildings(JSON.parse(buildingsRaw)).data.filter((b) => b.code);
});

const isSteps = (e: number) => graph.kindNames[graph.edgeKind[e]!] === STEPS_KIND;

describe('bikes and stairs (real data)', { timeout: 120_000 }, () => {
  it('riding along step-free routes never dismounts, except where the route itself is on stairs', () => {
    const legs = new Map<string, [number, number, number, number]>();
    for (let i = 0; i < coded.length; i++) {
      for (let j = 0; j < coded.length; j++) {
        if (i === j || (i + j) % 3 !== 0) continue;
        const r = planRoute(graph, routableEntrances(coded[i]!.entrances)[0]!, coded[j]!, {
          avoidSteps: true,
        });
        if (!r.ok) continue;
        for (let k = 1; k < r.polyline.length; k++) {
          const [ax, az] = r.polyline[k - 1]!;
          const [bx, bz] = r.polyline[k]!;
          legs.set(`${ax},${az},${bx},${bz}`, [ax, az, bx, bz]);
        }
      }
    }
    expect(legs.size).toBeGreaterThan(1500);
    // Some doors (SCL, LSB, ATK) are only reached by a short flight, which even the step-free
    // route ends on: leave out those legs and the ground next to their flights.
    const stairLegs = [...legs.values()].filter(([ax, az, bx, bz]) =>
      graph.nearestPointOnEdge((ax + bx) / 2, (az + bz) / 2, { maxDistance: 0.2, accept: isSteps }),
    );
    expect(stairLegs.length).toBeLessThan(10);
    const byTheirDoors = (x: number, z: number) =>
      stairLegs.some(([ax, az, bx, bz]) => Math.hypot(x - (ax + bx) / 2, z - (az + bz) / 2) < 6);
    const hits: string[] = [];
    for (const [ax, az, bx, bz] of legs.values()) {
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.01) continue;
      const heading = Math.atan2(bx - ax, bz - az);
      for (let d = 0; d <= length; d += 0.3) {
        const x = ax + ((bx - ax) * d) / length;
        const z = az + ((bz - az) * d) / length;
        if (stairsAhead(graph, x, z, heading, 11) && !byTheirDoors(x, z)) {
          hits.push(`${x.toFixed(1)},${z.toFixed(1)}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it('riding onto any staircase from either end dismounts', () => {
    const missed: string[] = [];
    let tried = 0;
    for (let e = 0; e < graph.edgeCount; e++) {
      if (!isSteps(e)) continue;
      for (const [p, q] of [
        [graph.edgeA[e]!, graph.edgeB[e]!],
        [graph.edgeB[e]!, graph.edgeA[e]!],
      ] as const) {
        const px = graph.xs[p]!;
        const pz = graph.zs[p]!;
        const length = Math.hypot(graph.xs[q]! - px, graph.zs[q]! - pz);
        const along = Math.atan2(graph.xs[q]! - px, graph.zs[q]! - pz);
        for (const angle of [0, -0.5, 0.5]) {
          const travel = along + angle;
          // An angled approach that points more down an adjoining path than onto the stairs is
          // riding onto the path.
          let toPath = Infinity;
          for (let k = graph.adjStart[p]!; k < graph.adjStart[p + 1]!; k++) {
            if (isSteps(graph.adjEdge[k]!)) continue;
            const o = graph.adjNode[k]!;
            const off = travel - Math.atan2(graph.xs[o]! - px, graph.zs[o]! - pz);
            toPath = Math.min(toPath, Math.abs(Math.atan2(Math.sin(off), Math.cos(off))));
          }
          if (angle !== 0 && toPath <= Math.abs(angle) + 0.06) continue;
          for (const speed of [1, 5.5, 11, 16, -2.2]) {
            tried++;
            const heading = speed < 0 ? travel + Math.PI : travel;
            const sin = Math.sin(travel);
            const cos = Math.cos(travel);
            let x = px - 3 * sin;
            let z = pz - 3 * cos;
            let off = false;
            for (let d = -3; d <= Math.min(length, 2.2); d += Math.abs(speed) / 30) {
              const nx = px + d * sin;
              const nz = pz + d * cos;
              if (stairsAhead(graph, nx, nz, heading, speed, x, z)) {
                off = true;
                break;
              }
              x = nx;
              z = nz;
            }
            if (!off) missed.push(`edge ${e} from node ${p}, angle ${angle}, ${speed} m/s`);
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(2500);
    expect(missed).toEqual([]);
  });
});
