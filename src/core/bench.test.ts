import { describe, expect, it } from 'vitest';
import { findPath } from './astar';
import type { NavGraphData } from './data';
import { buildNavGraph } from './navgraph';
import { planRoute } from './route';

/** `size` x `size` grid, 10 m spacing; every 7th edge is a road, a few diagonals are steps. */
function gridGraph(size: number): NavGraphData {
  const nodes: NavGraphData['nodes'] = [];
  const edges: NavGraphData['edges'] = [];
  const id = (i: number, j: number) => `n${i}_${j}`;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++)
      nodes.push({ id: id(i, j), x: i * 10, z: j * 10, y: (i + j) * 0.01 });
  let k = 0;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const kind = (n: number) => (n % 7 === 0 ? 'road' : 'footway');
      if (i + 1 < size)
        edges.push({ a: id(i, j), b: id(i + 1, j), length: 10, kind: kind(k++), stepFree: true });
      if (j + 1 < size)
        edges.push({ a: id(i, j), b: id(i, j + 1), length: 10, kind: kind(k++), stepFree: true });
    }
  }
  return { nodes, edges };
}

/**
 * Wall-clock assertions are flaky on a busy machine (parallel test workers, dev servers, other agents),
 * so by default they only guard against order-of-magnitude regressions with a generous budget
 * (`BUDGET_MS`). Set `VITE_BENCH=1` for the strict budget (`STRICT_MS`) and to log timings, e.g.
 * `VITE_BENCH=1 npx vitest run src/core/bench.test.ts` on an otherwise idle machine.
 * Correctness (route found, expected graph size) is always asserted.
 */
const STRICT = import.meta.env.VITE_BENCH === '1';
const STRICT_MS = 20;
const BUDGET_MS = 500;
const budgetMs = STRICT ? STRICT_MS : BUDGET_MS;

function checkTime(label: string, ms: number): void {
  if (STRICT) console.log(`[bench] ${label}: ${ms.toFixed(2)} ms (budget ${STRICT_MS} ms)`);
  expect(ms, `${label} (ms)`).toBeLessThan(budgetMs);
}

function bestOf(runs: number, fn: () => void): number {
  let best = Infinity;
  for (let r = 0; r < runs; r++) {
    const t0 = performance.now();
    fn();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

describe('benchmark: ~20k node grid', () => {
  const size = 142; // 20,164 nodes, ~40k edges
  const graph = buildNavGraph(gridGraph(size));

  it('has the expected size', () => {
    expect(graph.nodeCount).toBe(size * size);
    expect(graph.edgeCount).toBe(2 * size * (size - 1));
  });

  it('finds a corner-to-corner route within the time budget', () => {
    const last = `n${size - 1}_${size - 1}`;
    findPath(graph, 'n0_0', last); // warm-up (JIT)
    let found = false;
    const ms = bestOf(5, () => {
      found = findPath(graph, 'n0_0', last).found;
    });
    expect(found).toBe(true);
    checkTime('corner-to-corner A*', ms);
  });

  it('plans a full route (snap + A* + steps) between arbitrary points within the time budget', () => {
    const dest = {
      name: 'Far Building',
      centroid: { x: 1300, z: 1300 },
      entrances: [
        { x: 1305, z: 1292 },
        { x: 1280, z: 1310 },
      ],
    };
    const from = { x: 3, z: 4 };
    planRoute(graph, from, dest);
    let ok = false;
    const ms = bestOf(5, () => {
      ok = planRoute(graph, from, dest).ok;
    });
    expect(ok).toBe(true);
    checkTime('full planRoute', ms);
  });
});
